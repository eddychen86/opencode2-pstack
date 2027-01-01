// Where noodle mode finds its work: a list in a file, or GitHub issues. Also reads the command that starts it.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { issuesOf } from "./boundaries.ts";
import { listPullRequests, run } from "./github.ts";

export const TODO_FILE = "todos.md";
export const SOURCES = ["todo", "github", "linear", "jira"] as const;
export type SourceName = (typeof SOURCES)[number];
export type Task = { id: string; title: string; body: string; url?: string; /** An open pull request that says it is for this task. */ pr?: string; /** Why nobody may start it, when that is so. */ hold?: string };

const hash = (text: string) => createHash("sha256").update(text).digest("hex").slice(0, 8);

/** The open items under `## Ready`, each with its line number. Indented lines below an item belong to it. */
function readyItems(text: string): (Task & { line: number })[] {
  const items: (Task & { line: number })[] = [];
  let isReady = false;
  let isFenced = false;
  let open: (typeof items)[number] | undefined;
  text.split(/\r?\n/).forEach((line, index) => {
    if (/^\s*(```|~~~)/.test(line)) isFenced = !isFenced;
    const heading = isFenced ? undefined : line.match(/^(#{1,6})\s+(.*?)\s*#*\s*$/);
    if (heading && heading[1].length <= 2) {
      isReady = heading[1].length === 2 && heading[2].toLowerCase() === "ready";
      open = undefined;
    }
    if (!isReady || heading) return;
    const [, box, title] = (!isFenced && line.match(/^[-*+]\s+\[([ xX])\]\s+(.*\S)/)) || [];
    if (title) {
      open = box === " " ? { id: "", title, body: "", line: index } : undefined;
      if (open) items.push(open);
    } else if (open && /^\s+\S/.test(line)) open.body += `${line.trim()}\n`;
    else if (line.trim()) open = undefined;
  });
  return items.map((item) => ({ ...item, id: hash(`${item.title}\n${item.body}`) }));
}

export function readTodos(root: string): Task[] | undefined {
  const file = join(root, TODO_FILE);
  return existsSync(file) ? readyItems(readFileSync(file, "utf8")).map(({ line: _, ...task }) => task) : undefined;
}

/** Ticks one item, and changes nothing else in the file. */
export function tickTodo(root: string, id: string): boolean {
  const file = join(root, TODO_FILE);
  if (!existsSync(file)) return false;
  const text = readFileSync(file, "utf8");
  const item = readyItems(text).find((task) => task.id === id);
  if (!item) return false;
  const lines = text.split("\n");
  lines[item.line] = lines[item.line].replace("[ ]", "[x]");
  writeFileSync(file, lines.join("\n"));
  return true;
}

export const LABELS = { developing: "pstack:in-progress", verifying: "pstack:verifying", awaiting: "pstack:awaiting-approval", blocked: "pstack:blocked" } as const;

type Issue = { number: number; title: string; body: string; url: string; labels: { name: string }[] };
const rank = ({ labels }: Issue) => {
  const levels = labels.flatMap(({ name }) => {
    const digit = name.match(/^p(?:riority)?[-:/ ]*([0-9])$/i)?.[1];
    const word = ["critical", "urgent", "high", "medium", "low"].indexOf(name.toLowerCase().replace(/^priority[-:/ ]*/, ""));
    return digit ? [Number(digit)] : word < 0 ? [] : [Math.max(0, word - 1)];
  });
  return Math.min(9, ...levels);
};
export const issueNumber = (id: string) => id.replace("issue-", "");
const taskOf = ({ number, title, body, url }: Issue): Task => ({ id: `issue-${number}`, title, body, url });

/** When the content last changed, and when the label was set. GitHub lets anyone edit an issue that they opened, also after a maintainer chose it. */
async function changedAfterLabel(cwd: string, number: number, label: string): Promise<boolean> {
  const query = "query($owner:String!,$name:String!,$number:Int!){repository(owner:$owner,name:$name){issue(number:$number){lastEditedAt timelineItems(last:100,itemTypes:[LABELED_EVENT,RENAMED_TITLE_EVENT]){nodes{__typename ... on LabeledEvent{createdAt label{name}} ... on RenamedTitleEvent{createdAt}}}}}}";
  const text = await run("gh", ["api", "graphql", "-f", `query=${query}`, "-F", "owner={owner}", "-F", "name={repo}", "-F", `number=${number}`], cwd);
  type Node = { __typename: string; createdAt: string; label?: { name: string } };
  const issue = JSON.parse(text).data.repository.issue as { lastEditedAt: string | null; timelineItems: { nodes: Node[] } };
  const { nodes } = issue.timelineItems;
  const labeled = nodes.filter((node) => node.label?.name === label).map((node) => node.createdAt).sort().at(-1);
  const edited = [issue.lastEditedAt ?? "", ...nodes.filter((node) => node.__typename === "RenamedTitleEvent").map((node) => node.createdAt)].sort().at(-1)!;
  return !labeled || edited > labeled;
}

/** The open issues with this label, the most urgent and then the oldest first. At most `count` of them, because each one is checked. */
export async function readIssues(cwd: string, label: string, count: number): Promise<Task[]> {
  const issues = JSON.parse(await run("gh", ["issue", "list", "--state", "open", "--label", label, "--limit", "100", "--json", "number,title,body,url,labels"], cwd)) as Issue[];
  if (!issues.length) return [];
  const chosen = issues.sort((a, b) => rank(a) - rank(b) || a.number - b.number).slice(0, count);
  const open = await listPullRequests(cwd, "open", ["number", "url", "title", "body"]);
  return Promise.all(chosen.map(async (issue) => {
    const pr = open.find(({ title, body }) => issuesOf({ title, text: body }).includes(`#${issue.number}`));
    const hold = (await changedAfterLabel(cwd, issue.number, label)) ? `it was edited after it got \`${label}\`, so read it and set the label again` : undefined;
    return { ...taskOf(issue), ...(pr ? { pr: pr.url } : {}), ...(hold ? { hold } : {}) };
  }));
}

/** The issue as it is now, or undefined when it is closed. */
export async function readIssue(cwd: string, id: string): Promise<Task | undefined> {
  const issue = JSON.parse(await run("gh", ["issue", "view", issueNumber(id), "--json", "number,title,body,url,state"], cwd)) as Issue & { state: string };
  return issue.state === "OPEN" ? taskOf(issue) : undefined;
}

/** Leaves the issue with this one label of ours, or with none. */
export async function labelIssue(cwd: string, id: string, ready: string, state?: keyof typeof LABELS): Promise<void> {
  const label = state && LABELS[state];
  if (label) await run("gh", ["label", "create", label, "--color", "5319E7", "--description", "Set by noodle mode"], cwd).catch(() => {}); // It fails when the label exists.
  const { labels } = JSON.parse(await run("gh", ["issue", "view", issueNumber(id), "--json", "labels"], cwd)) as Issue;
  const old = labels.map(({ name }) => name).filter((name) => name !== label && [ready, ...Object.values(LABELS)].includes(name));
  const flags = [...(label ? ["--add-label", label] : []), ...old.flatMap((name) => ["--remove-label", name])];
  if (flags.length) await run("gh", ["issue", "edit", issueNumber(id), ...flags], cwd);
}
export const closeIssue = (cwd: string, id: string) => run("gh", ["issue", "close", issueNumber(id)], cwd);

const UNITS: Record<string, number> = { m: 60_000, min: 60_000, mins: 60_000, minute: 60_000, minutes: 60_000, h: 3_600_000, hr: 3_600_000, hrs: 3_600_000, hour: 3_600_000, hours: 3_600_000 };
/** `3h`, `90 minutes`, or `1h30m`, in milliseconds. */
export function durationOf(text: string): number | undefined {
  const parts = [...text.trim().toLowerCase().matchAll(/(\d+(?:\.\d+)?)\s*([a-z]+)\s*/g)];
  const total = parts.reduce((sum, [, count, unit]) => sum + Number(count) * (UNITS[unit] ?? Number.NaN), 0);
  return parts.length && parts.map(([part]) => part).join("") === text.trim().toLowerCase() && total > 0 ? total : undefined;
}

export type Command = { action: "start"; source?: SourceName | "auto"; stopAfter?: number; extra: string } | { action: "status" | "pause" | "resume" | "stop"; now?: boolean } | { action: "wrong"; why: string };

/** Reads what follows `/pstack:noodle-mode`. Flags come first, and the rest goes to the workers. */
export function parseCommand(text: string): Command {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const [verb, ...others] = words;
  if (["status", "pause", "resume", "stop"].includes(verb) && others.every((word) => verb === "stop" && word === "--now")) {
    return { action: verb as "stop", ...(others.length ? { now: true } : {}) };
  }
  const sources: (SourceName | "auto")[] = [];
  let stopAfter: number | undefined;
  while (words[0]?.startsWith("--")) {
    const flag = words.shift()!;
    if ([...SOURCES, "auto"].some((name) => flag === `--${name}`)) sources.push(flag.slice(2) as SourceName);
    else if (flag === "--for") {
      stopAfter = durationOf(words.shift() ?? "");
      if (!stopAfter) return { action: "wrong", why: "`--for` needs a time, such as `--for 3h`" };
    } else return { action: "wrong", why: `\`${flag}\` is not an option. The options: ${[...SOURCES, "auto"].map((name) => `\`--${name}\``).join(", ")}, and \`--for <time>\`` };
  }
  if (new Set(sources).size > 1) return { action: "wrong", why: `${sources.map((name) => `\`--${name}\``).join(" and ")} name more than one source, and noodle mode uses one at a time` };
  return { action: "start", ...(sources[0] ? { source: sources[0] } : {}), ...(stopAfter ? { stopAfter } : {}), extra: words.join(" ") };
}
