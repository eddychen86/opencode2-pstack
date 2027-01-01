// A fake Linear or Jira MCP server over stdio. The issues are in the JSON file that TRACKER_FILE names.
// Linear answers with indented lines, and Jira with JSON as text and with five search results at most, as the real ones do.
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";

type Issue = { key: string; title: string; body: string; priority: string; status: string; labels: string[]; createdAt: string; project?: string; history: { at: string; what: string }[]; comments: string[]; links?: string[] };
const file = process.env.TRACKER_FILE!;
const isLinear = process.env.TRACKER === "linear";
const read = () => JSON.parse(readFileSync(file, "utf8")) as Issue[];
const write = (key: string, change: (issue: Issue) => void) => {
  const issues = read();
  change(issues.find((issue) => issue.key === key)!);
  writeFileSync(file, JSON.stringify(issues));
};
const find = (key: string) => {
  const issue = read().find((item) => item.key === key);
  if (!issue) throw new Error(`there is no ${key}`);
  return issue;
};

/** One space for each level, and texts without quotes. */
function indented(value: unknown, depth = 0): string {
  const pad = " ".repeat(depth);
  const after = (item: unknown): string => {
    if (Array.isArray(item) ? item.length : typeof item === "object" && item && Object.keys(item).length) return `\n${indented(item, depth + 1)}`;
    const text = typeof item === "string" ? item : JSON.stringify(item);
    return text.includes("\n") ? ` |\n${text.split("\n").map((line) => `${pad} ${line}`).join("\n")}` : ` ${text}`;
  };
  return Array.isArray(value) ? value.map((item) => `${pad}-${after(item)}`).join("\n") : Object.entries(value as object).map(([name, item]) => `${pad}${name}:${after(item)}`).join("\n");
}

const TYPES: Record<string, string> = { Todo: "unstarted", "In Progress": "started", Done: "completed" };
const LABELS = `${file}.labels`;
const labels = () => { try { return readFileSync(LABELS, "utf8").split("\n"); } catch { return []; } };
const linearIssue = ({ key, title, body, priority, status, labels, createdAt, project }: Issue) => ({ id: `uuid-${key}`, identifier: key, title, description: body, url: `https://linear.app/x/issue/${key}`, status, statusType: TYPES[status], priority, createdAt, project: project ? { id: `uuid-${project}`, name: project } : null, labels: labels.map((name) => ({ id: name, name })) });
const jiraIssue = ({ key, title, body, status, labels }: Issue) => ({ id: "1", key, fields: { summary: title, description: body, status: { name: status, statusCategory: { key: status === "Done" ? "done" : "new" } }, labels } });
const history = ({ history }: Issue) => history.map(({ at, what }) => (what.startsWith("+") ? { at, type: "label_change", actor: "Ada", description: `Added labels "${what.slice(1)}"` } : { at, type: `${what}_change`, actor: "Ada", description: `Changed the ${what} from "a" to "+pstack:ready"` }));

type Tool = { required: string[]; optional?: string[]; run: (args: any) => unknown };
const LINEAR: Record<string, Tool> = {
  ListTeams: { required: [], optional: ["query", "limit", "select"], run: () => ({ totalCount: 2, page: { offset: 0, count: 2, hasMore: false }, teams: [{ id: "t-1", name: "Eng two", key: "ENG2" }, { id: "t-2", name: "Eng", key: "ENG" }] }) },
  ListProjects: { required: ["view"], optional: ["limit", "skip", "select"], run: () => ({ page: { hasMore: false }, projects: [{ id: "uuid-Shop", name: "Shop" }] }) },
  ListIssueLabels: { required: [], optional: ["name", "view", "select", "limit"], run: ({ name }) => ({ page: { hasMore: false }, labels: labels().includes(name) ? [{ id: name, name }] : [] }) },
  CreateIssueLabel: { required: ["name"], optional: ["color", "description", "team"], run: ({ name }) => (appendFileSync(LABELS, `${name}\n`), { success: true }) },
  ListIssues: {
    required: ["view"],
    optional: ["filter", "limit", "orderBy", "select"],
    run: ({ view, filter }) => ({ page: { hasMore: false }, issues: read().filter((issue) => view.teamId === "t-2" && issue.labels.includes(filter.labels.$any) && !filter.statusType.$not.includes(TYPES[issue.status]) && (!filter.project || `uuid-${issue.project}` === filter.project.$is)).map(linearIssue) }),
  },
  RetrieveEntities: { required: ["entities"], optional: ["selectByType"], run: ({ entities }) => ({ entities: entities.map(({ id }: { id: string }) => linearIssue(find(id))) }) },
  QueryIssueActivity: { required: ["issues"], optional: ["include", "limit"], run: ({ issues }) => ({ issue: { identifier: issues[0].id }, pagination: { hasMore: false }, timeline: history(find(issues[0].id)) }) },
  UpdateIssue: {
    required: ["issue"],
    optional: ["labels", "state", "links"],
    run: ({ issue: { id }, labels: changes = [], state, links = [] }) => {
      write(id.slice(5), (issue) => {
        for (const { type, labels: list } of changes) {
          const names = list.map(({ name }: { name: string }) => name);
          if (names.some((name: string) => !labels().includes(name))) throw new Error("unknown label");
          issue.labels = [...issue.labels.filter((name) => !names.includes(name)), ...(type === "add" ? names : [])];
        }
        if (state) issue.status = Object.keys(TYPES).find((name) => TYPES[name] === state.type)!;
        issue.links = [...new Set([...(issue.links ?? []), ...links.map(({ url }: { url: string }) => url)])];
      });
      return { success: true };
    },
  },
  PostComment: { required: ["body", "target"], run: ({ body, target }) => (write(target.id.slice(5), (issue) => issue.comments.push(body)), { success: true }) },
};
const data = (value: unknown) => ({ data: value });
const TRANSITIONS = [{ id: "11", name: "Start work", to: { name: "In Progress" } }, { id: "31", name: "Ship", to: { name: "Done" } }];
const JIRA: Record<string, Tool> = {
  getAccessibleAtlassianResources: { required: [], run: () => data([{ id: "cloud", url: "https://x.atlassian.net", scopes: ["a"] }, { id: "cloud", url: "https://x.atlassian.net", scopes: ["b"] }]) },
  searchJiraIssuesUsingJql: {
    required: ["cloudId", "jql"],
    optional: ["fields", "maxResults"],
    run: ({ jql, maxResults }) => {
      const label = jql.match(/labels = "(.+?)"/)?.[1];
      const skipped = jql.match(/NOT IN \((.+?)\)/)?.[1] ?? "";
      const all = read().filter((issue) => jql.includes(`project = "${issue.key.split("-")[0]}"`) && !skipped.includes(`"${issue.key}"`) && (!label || (issue.labels.includes(label) && issue.status !== "Done")));
      return { issues: { totalCount: all.length, nodes: all.slice(0, Math.min(5, maxResults)).map(jiraIssue), pageInfo: { hasNextPage: false, endCursor: null } } };
    },
  },
  getJiraIssue: { required: ["cloudId", "issueIdOrKey"], optional: ["fields", "view", "responseContentFormat"], run: ({ issueIdOrKey }) => data(jiraIssue(find(issueIdOrKey))) },
  listJiraIssueChangelogs: {
    required: ["cloudId", "issueIdOrKey"],
    optional: ["startAt", "maxResults"],
    run: ({ issueIdOrKey, startAt, maxResults }) => {
      const all = find(issueIdOrKey).history.map(({ at, what }) => ({ created: at, items: [what.startsWith("+") ? { field: "labels", fromString: "", toString: `a ${what.slice(1)}` } : { field: what === "title" ? "summary" : what, toString: "b" }] }));
      return data({ startAt, total: all.length, isLast: startAt + maxResults >= all.length, values: all.slice(startAt, startAt + maxResults) });
    },
  },
  listJiraIssueTransitions: { required: ["cloudId", "issueIdOrKey"], run: ({ issueIdOrKey }) => data({ transitions: TRANSITIONS.filter(({ to }) => to.name !== find(issueIdOrKey).status) }) },
  transitionJiraIssue: { required: ["cloudId", "issueIdOrKey"], optional: ["transitionId"], run: ({ issueIdOrKey, transitionId }) => (write(issueIdOrKey, (issue) => (issue.status = TRANSITIONS.find(({ id }) => id === transitionId)!.to.name)), data({ ok: true })) },
  editJiraIssue: { required: ["cloudId", "issueIdOrKey"], optional: ["fields"], run: ({ issueIdOrKey, fields }) => (write(issueIdOrKey, (issue) => (issue.labels = fields.labels)), data(jiraIssue(find(issueIdOrKey)))) },
  addOrEditJiraIssueComment: { required: ["cloudId", "issueIdOrKey", "commentBody"], optional: ["contentFormat"], run: ({ issueIdOrKey, commentBody }) => (write(issueIdOrKey, (issue) => issue.comments.push(commentBody)), data({ id: "1" })) },
};
const TOOLS = isLinear ? LINEAR : JIRA;

function answer(method: string, params: any) {
  if (method === "initialize") return { protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "tracker", version: "1.0.0" } };
  if (method === "tools/list") return { tools: Object.entries(TOOLS).map(([name, { required, optional = [] }]) => ({ name, description: name, inputSchema: { type: "object", properties: Object.fromEntries([...required, ...optional].map((field) => [field, {}])), required, additionalProperties: false } })) };
  if (method !== "tools/call") return {};
  appendFileSync(`${file}.log`, `${params.name}\n`);
  const { required, optional = [], run } = TOOLS[params.name];
  const args = params.arguments ?? {};
  try {
    const wrong = [...required.filter((name) => !(name in args)), ...Object.keys(args).filter((name) => ![...required, ...optional].includes(name))];
    if (wrong.length) throw new Error(`wrong arguments: ${wrong}`);
    const value = run(args);
    return { content: [{ type: "text", text: isLinear ? indented(value) : JSON.stringify(value) }] };
  } catch (error) {
    return { isError: true, content: [{ type: "text", text: String(error) }] };
  }
}

for await (const line of createInterface({ input: process.stdin })) {
  const { id, method, params } = JSON.parse(line);
  if (id !== undefined) console.log(JSON.stringify({ jsonrpc: "2.0", id, result: answer(method, params) }));
}
