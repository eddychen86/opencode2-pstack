// Noodle mode's sources other than `todos.md`: GitHub issues, Linear, and Jira. Linear and Jira go through the user's MCP servers.
import type { Calls, ToolCall } from "./mcp.ts";
import type { Jira, Linear } from "./settings.ts";
import { closeIssue, issueNumber, LABELS, labelIssue, readIssue, readIssues, type SourceName, type Task } from "./tasks.ts";

export type TrackerName = Exclude<SourceName, "todo">;
type Shown = keyof typeof LABELS;
export type Tracker = {
  /** Throws when the settings name something that is not there. Runs once, when noodle mode starts. */
  check(): Promise<void>;
  /** The open issues with the label, the most urgent and then the oldest first. */
  ready(count: number): Promise<Task[]>;
  /** The issue as it is now, or undefined when it is closed. */
  find(id: string): Promise<Task | undefined>;
  /** Shows the state with one label of ours, or takes them all away. */
  show(id: string, state?: Shown, about?: { change?: string; why?: string }): Promise<void>;
  close(id: string): Promise<void>;
};

/** Where a task comes from. Its ID says so, because tasks of an earlier run can be from another source. */
export const sourceOf = (id: string): SourceName => (id.match(/^(linear|jira)-[A-Za-z]/)?.[1] as SourceName) ?? (id.startsWith("issue-") ? "github" : "todo");
/** What people call the issue, such as `ENG-5`. */
export const keyOf = (id: string) => id.replace(/^(linear|jira)-/, "");
/** The line in the pull request that ties it to the issue. */
export const mentionOf = (id: string) => (sourceOf(id) === "github" ? `Closes #${issueNumber(id)}` : sourceOf(id) === "todo" ? undefined : keyOf(id));

export const github = (cwd: string, label: string): Tracker => ({
  check: async () => {},
  ready: (count) => readIssues(cwd, label, count),
  find: (id) => readIssue(cwd, id),
  show: (id, state) => labelIssue(cwd, id, label, state),
  async close(id) {
    if (await readIssue(cwd, id)) await closeIssue(cwd, id);
  },
});

type Fields = Record<string, unknown>;
const fieldsOf = (value: unknown): Fields => (typeof value === "object" && value !== null ? (value as Fields) : {});
/** A list, also when it is inside a page. */
const listOf = (value: unknown): Fields[] => {
  const list = Array.isArray(value) ? value : (fieldsOf(value).items ?? fieldsOf(value).nodes);
  return Array.isArray(list) ? list.map(fieldsOf) : [];
};
const textOf = (value: unknown) => (typeof value === "string" ? value : typeof value === "number" || typeof value === "boolean" ? String(value) : "");
const same = (a: unknown, b: string) => textOf(a).toLowerCase() === b.toLowerCase();
const time = (value: unknown) => Date.parse(textOf(value)) || 0;
const chunks = <T>(list: T[], size: number) => Array.from({ length: Math.ceil(list.length / size) }, (_, index) => list.slice(index * size, (index + 1) * size));

const editedText = (label: string) => `it was edited after it got \`${label}\`, so read it and set the label again`;
const UNKNOWN = "its history cannot be read, so nobody can tell if it was edited after you chose it";
/** Our labels that the issue has to lose. */
const oldLabels = (labels: string[], ready: string, state?: Shown) => labels.filter((name) => name !== (state && LABELS[state]) && [ready, ...Object.values(LABELS)].includes(name));

const CLOSED = ["completed", "canceled", "duplicate"];
const PRIORITIES = ["urgent", "high", "medium", "low"];
const NOTE = "Set by noodle mode";

/**
 * True when the title or the description changed after the label was set, and undefined when the history does not say.
 * An issue that was created with its label has no entry for it, so each edit counts then.
 */
export function editedInLinear(timeline: unknown, label: string): boolean | undefined {
  if (!Array.isArray(timeline)) return;
  let labeled = 0;
  let edited = 0;
  for (const { at, type, description } of timeline.map(fieldsOf)) {
    const text = textOf(description);
    if (!time(at)) return;
    // The names stand in quotes, and a title could say anything, so what is in quotes counts only for the label.
    const words = `${textOf(type)} ${text.replace(/"[^"]*"|<[^>]*>/g, "")}`.replace(/&\w+;/g, "");
    const added = text.match(/\badd(?:(?!\bremov).)*/is)?.[0] ?? "";
    if (/label/i.test(words) && added.includes(`"${label}"`)) labeled = Math.max(labeled, time(at));
    else if (/title|description|content/i.test(words)) edited = Math.max(edited, time(at));
  }
  // Linear gives the newest 100 entries.
  if (!labeled && timeline.length >= 100) return;
  return edited > labeled;
}

export function linear(calls: Calls, server: () => Promise<string>, { team, project }: Linear, label: string): Tracker {
  const call = async (...list: ToolCall[]) => calls(await server(), ...list);
  const SELECT = { id: true, identifier: true, title: true, description: true, url: true, statusType: true, trashed: true, createdAt: true, labels: true };
  const taskOf = (issue: Fields): Task => ({ id: `linear-${textOf(issue.identifier)}`, title: textOf(issue.title), body: textOf(issue.description), ...(issue.url ? { url: textOf(issue.url) } : {}) });
  const isOpen = (issue: Fields) => issue.trashed !== true && !CLOSED.includes(textOf(issue.statusType));
  const labelsOf = (issue: Fields) => listOf(issue.labels).map(({ name }) => textOf(name));
  const retrieve = (ids: string[], select: object = SELECT): ToolCall => ["RetrieveEntities", { entities: ids.map((id) => ({ type: "Issue", id })), selectByType: { Issue: select } }];

  async function teamID(): Promise<string> {
    const [answer] = await call(["ListTeams", { query: team, limit: 50, select: { id: true, key: true, name: true } }]);
    const teams = listOf(fieldsOf(answer).teams);
    const found = teams.find(({ key }) => same(key, team!));
    if (!found) throw new Error(`there is no Linear team with the key \`${team}\`. The key is the part before the number of an issue, such as \`ENG\` in \`ENG-5\``);
    return textOf(found.id);
  }
  async function projectID(teamId: string): Promise<string | undefined> {
    for (let skip = 0; project; skip += 50) {
      const [answer] = await call(["ListProjects", { view: { type: "Team", teamId }, limit: 50, skip, select: { id: true, name: true } }]);
      const projects = listOf(fieldsOf(answer).projects);
      const found = projects.find(({ name }) => same(name, project));
      if (found) return textOf(found.id);
      if (projects.length < 50) throw new Error(`the Linear team \`${team}\` has no project \`${project}\``);
    }
  }
  let scope: Promise<{ teamId: string; projectId?: string }> | undefined;
  /** Kept once it worked. */
  const scopeOf = () => (scope ??= (async () => {
    const teamId = await teamID();
    return { teamId, projectId: await projectID(teamId) };
  })().catch((error) => {
    scope = undefined;
    throw error;
  }));
  async function get(id: string): Promise<Fields> {
    const [answer] = await call(retrieve([keyOf(id)]));
    const issue = listOf(fieldsOf(answer).entities)[0];
    if (!issue) throw new Error(`Linear does not find ${keyOf(id)}`);
    return issue;
  }

  return {
    async check() {
      const { teamId } = await scopeOf();
      const names = [label, ...Object.values(LABELS)];
      const answers = await call(...names.map((name): ToolCall => ["ListIssueLabels", { name, view: { type: "Team", team: { id: teamId } }, select: { id: true, name: true } }]));
      const missing = names.filter((name, index) => !listOf(fieldsOf(answers[index]).labels ?? fieldsOf(answers[index]).issueLabels).some((found) => found.name === name));
      if (missing.length) await call(...missing.map((name): ToolCall => ["CreateIssueLabel", { name, color: "#5319E7", description: name === label ? "Noodle mode may work on it" : NOTE, team: { id: teamId } }]));
    },
    async ready(count) {
      const { teamId, projectId } = await scopeOf();
      const filter = { labels: { $any: label }, statusType: { $not: CLOSED }, ...(projectId ? { project: { $is: projectId } } : {}) };
      const [answer] = await call(["ListIssues", { view: { type: "Team", teamId, facet: "all", includeSubTeams: false }, filter, limit: 50, orderBy: "priority", select: { id: true, identifier: true, priority: true, createdAt: true, labels: true } }]);
      const rank = ({ priority }: Fields) => (PRIORITIES.indexOf(textOf(priority).toLowerCase()) + 1 || 9);
      const chosen = listOf(fieldsOf(answer).issues)
        .filter((issue) => labelsOf(issue).includes(label))
        .sort((a, b) => rank(a) - rank(b) || time(a.createdAt) - time(b.createdAt))
        .slice(0, count);
      const tasks = await Promise.all(chunks(chosen, 5).map(async (group) => {
        const ids = group.map(({ identifier }) => textOf(identifier));
        const [details, ...histories] = await call(retrieve(ids), ...ids.map((id): ToolCall => ["QueryIssueActivity", { issues: [{ id }], include: ["history"], limit: 100 }]));
        return ids.flatMap((id, index) => {
          const issue = listOf(fieldsOf(details).entities).find(({ identifier }) => identifier === id);
          if (!issue || !isOpen(issue)) return [];
          const history = fieldsOf(histories[index]);
          const edited = editedInLinear((listOf(history.results)[0] ?? history).timeline, label);
          return [{ ...taskOf(issue), ...(edited === false ? {} : { hold: edited ? editedText(label) : UNKNOWN }) }];
        });
      }));
      return tasks.flat();
    },
    async find(id) {
      const issue = await get(id);
      return isOpen(issue) ? taskOf(issue) : undefined;
    },
    async show(id, state, { change, why } = {}) {
      const issue = await get(id);
      const labels = labelsOf(issue);
      const old = oldLabels(labels, label, state);
      const changes = [
        ...(state && !labels.includes(LABELS[state]) ? [{ type: "add", labels: [{ name: LABELS[state] }] }] : []),
        ...(old.length ? [{ type: "remove", labels: old.map((name) => ({ name })) }] : []),
      ];
      const starts = state === "developing" && isOpen(issue) && issue.statusType !== "started";
      const values = { ...(changes.length ? { labels: changes } : {}), ...(starts ? { state: { type: "started" } } : {}), ...(change?.startsWith("http") ? { links: [{ url: change, title: "Pull request" }] } : {}) };
      await call(
        ...(Object.keys(values).length ? [["UpdateIssue", { issue: { id: textOf(issue.id) }, ...values }] as ToolCall] : []),
        ...(state === "blocked" ? [["PostComment", { target: { type: "Issue", id: textOf(issue.id) }, body: blockedText(label, why) }] as ToolCall] : []),
      );
    },
    async close(id) {
      const issue = await get(id);
      if (isOpen(issue)) await call(["UpdateIssue", { issue: { id: textOf(issue.id) }, state: { type: "completed" } }]);
    },
  };
}
const blockedText = (label: string, why = "") => `Noodle mode is blocked on this issue: ${why}.\n\nTo have it tried again, answer what is open, then set the label \`${label}\`.`;

/** True when the summary or the description changed after the label was set. Jira lists the changes with the oldest first. */
export function editedInJira(changes: Fields[], label: string): boolean {
  let labeled = 0;
  let edited = 0;
  const has = (value: unknown) => textOf(value).split(/\s+/).includes(label);
  for (const { created, items } of changes) {
    for (const item of listOf(items)) {
      // Each object has a method `toString`, so a missing field is no text.
      if (same(item.field, "labels") && has(item.toString) && !has(item.fromString)) labeled = Math.max(labeled, time(created));
      if (same(item.field, "summary") || same(item.field, "description")) edited = Math.max(edited, time(created) || Number.POSITIVE_INFINITY);
    }
  }
  return edited > labeled;
}

export function jira(calls: Calls, server: () => Promise<string>, { site, project, startStatus, doneStatus }: Jira, label: string): Tracker {
  const call = async (...list: ToolCall[]) => (await calls(await server(), ...list)).map((answer) => fieldsOf(answer).data ?? answer);
  const hostOf = (url: unknown) => textOf(url).toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  type Place = { cloudId: string; url: string };
  async function findPlace(): Promise<Place> {
    const [answer] = await call(["getAccessibleAtlassianResources", {}]);
    const places = listOf(Array.isArray(answer) ? answer : (fieldsOf(answer).resources ?? fieldsOf(answer).sites ?? fieldsOf(answer).values ?? answer));
    // One site can be there twice, once for Jira and once for Confluence.
    const sites = [...new Map(places.filter(({ id }) => id).map((found) => [textOf(found.id), { cloudId: textOf(found.id), url: `https://${hostOf(found.url)}` }])).values()];
    const fitting = site ? sites.filter(({ url }) => hostOf(url) === hostOf(site)) : sites;
    if (fitting.length === 1) return fitting[0];
    const names = sites.map(({ url }) => `\`${hostOf(url)}\``).join(", ") || "none";
    throw new Error(`${site ? `your Atlassian sign-in does not reach \`${site}\`` : "your Atlassian sign-in does not reach exactly one site, so name one with `noodle.jira.site`"}. It reaches: ${names}`);
  }
  let place: Promise<Place> | undefined;
  const placeOf = () => (place ??= findPlace().catch((error) => {
    place = undefined;
    throw error;
  }));
  /** The issues in an answer, whichever of its forms the server uses. */
  const issuesIn = (answer: unknown): Fields[] => (fieldsOf(answer).issues !== undefined ? listOf(fieldsOf(answer).issues) : fieldsOf(answer).key ? [fieldsOf(answer)] : []);
  const values = (issue: Fields) => fieldsOf(issue.fields);
  const statusOf = (issue: Fields) => textOf(fieldsOf(values(issue).status).name ?? values(issue).status);
  const isOpen = (issue: Fields) => {
    const { key, name } = fieldsOf(fieldsOf(values(issue).status).statusCategory);
    return !same(key, "done") && !same(name, "done") && !same(statusOf(issue), doneStatus);
  };
  const labelsOf = (issue: Fields) => (Array.isArray(values(issue).labels) ? (values(issue).labels as unknown[]).map(textOf) : undefined);
  const taskOf = (issue: Fields, { url }: Place): Task => ({ id: `jira-${textOf(issue.key)}`, title: textOf(values(issue).summary), body: textOf(values(issue).description), url: `${url}/browse/${textOf(issue.key)}` });
  const reading = ({ cloudId }: Place, key: string): ToolCall => ["getJiraIssue", { cloudId, issueIdOrKey: key, fields: ["summary", "description", "status", "labels"], view: "full", responseContentFormat: "markdown" }];
  const comment = ({ cloudId }: Place, key: string, commentBody: string): ToolCall => ["addOrEditJiraIssueComment", { cloudId, issueIdOrKey: key, commentBody, contentFormat: "markdown" }];

  async function get(id: string): Promise<Fields> {
    const [answer] = await call(reading(await placeOf(), keyOf(id)));
    const issue = issuesIn(answer)[0];
    if (!issue || !values(issue).summary) throw new Error(`Jira does not find ${keyOf(id)}`);
    return issue;
  }
  async function search(jql: string, maxResults = 50): Promise<Fields[]> {
    const { cloudId } = await placeOf();
    const [answer] = await call(["searchJiraIssuesUsingJql", { cloudId, jql, fields: ["summary", "status", "labels"], maxResults }]);
    return issuesIn(answer);
  }
  /** Every change of the issue, or undefined when there are too many to read. */
  async function historyOf(key: string): Promise<Fields[] | undefined> {
    const { cloudId } = await placeOf();
    const changes: Fields[] = [];
    for (let page = 0; page < 10; page++) {
      const [answer] = await call(["listJiraIssueChangelogs", { cloudId, issueIdOrKey: key, startAt: changes.length, maxResults: 50 }]);
      const { values: found, isLast, total } = fieldsOf(answer);
      if (!Array.isArray(found)) return;
      changes.push(...found.map(fieldsOf));
      if (isLast === true || changes.length >= Number(total ?? Number.POSITIVE_INFINITY)) return changes;
      if (!found.length) return total === undefined ? changes : undefined;
    }
  }
  /** Moves the issue to this status. Where its workflow does not allow that, a comment says so, and the issue stays. */
  async function moveTo(issue: Fields, status: string) {
    const key = textOf(issue.key);
    if (same(statusOf(issue), status)) return;
    const at = await placeOf();
    const [answer] = await call(["listJiraIssueTransitions", { cloudId: at.cloudId, issueIdOrKey: key }]);
    const moves = listOf(Array.isArray(answer) ? answer : fieldsOf(answer).transitions);
    const target = ({ to }: Fields) => fieldsOf(to).name ?? to;
    const found = moves.find((move) => same(target(move), status));
    const problem = found
      ? await call(["transitionJiraIssue", { cloudId: at.cloudId, issueIdOrKey: key, transitionId: textOf(found.id) }]).then(() => undefined, (error) => String(error.message))
      : "the workflow has no such step here";
    if (problem) await call(comment(at, key, `Noodle mode could not move this issue from "${statusOf(issue)}" to "${status}": ${problem}. Move it yourself, or change \`noodle.jira\` in the settings.`));
  }

  return {
    async check() {
      const { cloudId } = await placeOf();
      if (/\s/.test(label)) throw new Error(`the label \`${label}\` has a space, and a Jira label cannot have one`);
      // Jira refuses a search in a project that is not there.
      const [issue] = await search(`project = ${JSON.stringify(project)} ORDER BY created DESC`, 1);
      // Only the full list of tools has these two.
      if (issue) await call(["listJiraIssueTransitions", { cloudId, issueIdOrKey: textOf(issue.key) }], ["listJiraIssueChangelogs", { cloudId, issueIdOrKey: textOf(issue.key), startAt: 0, maxResults: 1 }]).catch((error) => {
        throw /has no tool/.test(String(error)) ? new Error(`${error.message}. The address of the MCP server has to end with \`?tools=all\``) : error;
      });
    },
    async ready(count) {
      const found: Fields[] = [];
      // The search sometimes gives five issues, and says that there are no more. So the next one leaves out what is here already.
      for (let isMore = true; isMore && found.length < count; ) {
        const seen = found.map(({ key }) => JSON.stringify(textOf(key)));
        const page = await search(`project = ${JSON.stringify(project)} AND labels = ${JSON.stringify(label)} AND statusCategory != Done${seen.length ? ` AND key NOT IN (${seen.join(", ")})` : ""} ORDER BY priority DESC, created ASC`);
        const fresh = page.filter((issue) => issue.key && !seen.includes(JSON.stringify(textOf(issue.key))));
        found.push(...fresh);
        isMore = fresh.length > 0;
      }
      const at = await placeOf();
      const tasks = await Promise.all(found.slice(0, count).map(async ({ key }): Promise<Task[]> => {
        const issue = await get(textOf(key));
        if (!isOpen(issue)) return [];
        const history = await historyOf(textOf(key));
        const hold = !history ? UNKNOWN : editedInJira(history, label) ? editedText(label) : undefined;
        return [{ ...taskOf(issue, at), ...(hold ? { hold } : {}) }];
      }));
      return tasks.flat();
    },
    async find(id) {
      const issue = await get(id);
      return isOpen(issue) ? taskOf(issue, await placeOf()) : undefined;
    },
    async show(id, state, { change, why } = {}) {
      const at = await placeOf();
      const key = keyOf(id);
      const issue = await get(id);
      const labels = labelsOf(issue);
      // An edit sets the whole list, so without the list it would take the user's own labels away.
      if (!labels && !state) return;
      if (!labels) throw new Error(`Jira did not say which labels ${key} has`);
      const old = oldLabels(labels, label, state);
      const next = [...labels.filter((name) => !old.includes(name)), ...(state && !labels.includes(LABELS[state]) ? [LABELS[state]] : [])];
      if (next.join() !== labels.join()) await call(["editJiraIssue", { cloudId: at.cloudId, issueIdOrKey: key, fields: { labels: next } }]);
      if (state === "developing" && isOpen(issue)) await moveTo(issue, startStatus);
      if (state === "awaiting" && change?.startsWith("http")) await call(comment(at, key, `Verified, and waiting for you to merge: ${change}`));
      if (state === "blocked") await call(comment(at, key, blockedText(label, why)));
    },
    async close(id) {
      const issue = await get(id);
      if (isOpen(issue)) await moveTo(issue, doneStatus);
    },
  };
}
