// The decision log of a run: a table of tab-separated values that only grows, in the shape of the show-me-your-work skill.
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { run } from "./github.ts";

const COLUMNS = ["phase", "decision", "why", "evidence", "result"] as const;
export type Row = Record<(typeof COLUMNS)[number], string>;

export const ROW = {
  type: "object",
  additionalProperties: false,
  required: [...COLUMNS],
  properties: {
    phase: { type: "string", description: "The task or the workstream." },
    decision: { type: "string", description: "What was chosen or done, in one line." },
    why: { type: "string", description: "The reason, in plain words." },
    evidence: { type: "string", description: "A pointer that proves it: a commit, a pull request, `file:line`, a session ID, or a path." },
    result: { type: "string", description: "The outcome or the state, such as `tests green`, `started`, or `blocked`." },
  },
};

/** Keeps a cell on one line, and keeps a spreadsheet from running it. */
export const cell = (text: string) => text.replace(/[\t\r\n]+/g, " ").replace(/^(?=[=+\-@])/, "'");

export function addRow(file: string, row: Row): void {
  mkdirSync(dirname(file), { recursive: true });
  if (!existsSync(file)) appendFileSync(file, `${["ts", ...COLUMNS].join("\t")}\n`);
  const at = new Date().toISOString().replace(/\.\d+/, "");
  appendFileSync(file, `${[at, ...COLUMNS.map((column) => cell(row[column]))].join("\t")}\n`);
}

/** The header and the newest rows. */
export function lastRows(file: string, count: number): string {
  if (!existsSync(file)) return "";
  const [head, ...rows] = readFileSync(file, "utf8").trimEnd().split("\n");
  return [head, ...rows.slice(-count)].join("\n");
}

/** `owner/repo` of the `origin` remote, else the name of the folder with the main checkout. */
export async function projectOf(cwd: string): Promise<string> {
  const git = (...args: string[]) => run("git", args, cwd).then((text) => text.trim(), () => "");
  const [, name] = (await git("remote", "get-url", "origin")).replace(/\/$/, "").replace(/\.git$/, "").match(/[/:]([\w.-]+\/[\w.-]+)$/) ?? [];
  if (name && !name.split("/").includes("..")) return name;
  const shared = await git("rev-parse", "--path-format=absolute", "--git-common-dir");
  return basename(shared ? dirname(shared) : resolve(cwd));
}

/** One log for each run. A run is the session that the user talks to, with every subagent under it. */
export const logFile = async (data: string, cwd: string, rootID: string) => join(data, "opencode2-pstack", await projectOf(cwd), rootID, "decisions.tsv");
