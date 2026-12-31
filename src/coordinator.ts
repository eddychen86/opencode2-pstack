// What the coordinator may do: read, create worktrees, start workers, and change issue labels. Everything else is a worker's job.
import { type Segment, programOf, segments } from "./shell.ts";

/** Tools of MCP servers that write to a repository. */
const REMOTE_WRITES = /(^|[_.-])(create_or_update_file|push_files|delete_file|create_?pull_?request|update_?pull_?request(_branch)?)$/i;
export const isRemoteWrite = (tool: string) => REMOTE_WRITES.test(tool);

/** Programs that only read, with the flags that would make them write or run something. */
const READERS: Record<string, RegExp | undefined> = {
  ...Object.fromEntries("cat head tail wc grep egrep fgrep ls stat file pwd cd echo printf which test [ true false jq du basename dirname realpath readlink cut tr diff cmp column nl date sleep".split(" ").map((name) => [name, undefined])),
  find: /^-(delete|exec|execdir|ok|okdir|fprint0?|fprintf|fls)$/,
  rg: /^--(pre|hostname-bin)(=|$)/,
  sort: /^-[a-zA-Z]*o|^--compress-program/,
  tree: /^-[a-zA-Z]*o/,
};
const GIT_READS = "status log show diff rev-parse rev-list merge-base ls-files ls-remote ls-tree cat-file blame grep describe for-each-ref name-rev shortlog".split(" ");
const GH_READS: Record<string, string[]> = { pr: ["view", "list", "diff", "checks", "status"], issue: ["view", "list", "status"], run: ["view", "list", "watch"], repo: ["view", "list"], label: ["list"], release: ["view", "list"], workflow: ["view", "list"], search: ["issues", "prs", "commits", "code", "repos"], auth: ["status"] };

const isFlag = (word: string) => word.startsWith("-");
const only = (args: string[], allowed: string[]) => args.every((arg) => !isFlag(arg) || allowed.includes(arg.split("=")[0]));

function gitAllowed(args: string[]): boolean {
  while (args[0] === "-C" || args[0] === "--no-pager") args = args.slice(args[0] === "-C" ? 2 : 1);
  const [verb, ...rest] = args;
  // These flags write a file, open a program, or run one on the other side. Git also takes the start of a long flag.
  if (rest.some((arg) => /^--(ou|open|ext-d|upl|exe)/.test(arg) || (verb === "grep" && /^-[a-zA-Z]*O/.test(arg)))) return false;
  if (GIT_READS.includes(verb)) return true;
  if (verb === "branch") {
    const lists = rest.some((arg) => /^(-[arv]*l[arv]*|--list|--contains|--no-contains|--merged|--no-merged|--points-at)(=|$)/.test(arg));
    const flags = rest.filter((arg) => !/^-[arvl]+$/.test(arg));
    return only(flags, ["--all", "--remotes", "--verbose", "--list", "--show-current", "--contains", "--no-contains", "--merged", "--no-merged", "--points-at", "--sort", "--format"]) && (lists || rest.every(isFlag));
  }
  if (verb === "tag") return !rest.length || ["-l", "--list"].includes(rest[0]);
  if (verb === "remote") return !rest.length || ["-v", "show", "get-url"].includes(rest[0]);
  if (verb === "config") return ["get", "list", "--get", "--get-all", "--get-regexp", "--list", "-l"].includes(rest[0]);
  if (verb === "stash" || verb === "reflog") return ["list", "show"].includes(rest[0]) || (verb === "reflog" && !rest.length);
  if (verb === "worktree") return ["list", "add"].includes(rest[0]);
  // `a:b` would write a local branch.
  return verb === "fetch" && only(rest, ["--all", "--prune", "-p", "--tags", "-t", "--quiet", "-q", "--depth", "--no-tags"]) && !rest.some((arg) => arg.includes(":"));
}

function ghAllowed(args: string[]): boolean {
  while (args[0] === "-R" || args[0] === "--repo") args = args.slice(2);
  const [group, verb, ...rest] = args;
  if (GH_READS[group]?.includes(verb)) return true;
  if (group === "issue" && verb === "edit") return only(rest, ["--add-label", "--remove-label", "-R", "--repo"]);
  if (group === "issue") return ["close", "reopen"].includes(verb);
  if (group !== "api") return false;
  const all = args.slice(1);
  const method = all.flatMap((arg, index) => arg.match(/^(?:-X|--method=)(.+)$/)?.[1] ?? (["-X", "--method"].includes(arg) ? [all[index + 1]] : []));
  return !all.some((arg) => /^(-[fF]|--(raw-)?field|--input)/.test(arg)) && method.every((name) => name?.toUpperCase() === "GET");
}

function segmentProblem({ words, inner, writes }: Segment): string | undefined {
  if (writes.length) return `it writes to \`${writes[0]}\``;
  for (const line of inner) {
    const problem = shellProblem(line);
    if (problem) return problem;
  }
  if (!words.length || (words.length === 1 && ["fi", "done", "}"].includes(words[0].text))) return;
  const [program, ...args] = programOf(words).map(({ text }) => text);
  // A variable set here could hide a flag, or change the program that Git opens.
  if (!program || /^\w+\+?=/.test(words[0].text)) return "it sets a variable, or runs a program through another one";
  const shown = `\`${[program, ...args.slice(0, 2)].join(" ")}\` is not on the list of commands that only read`;
  if (program === "git") return gitAllowed(args) ? undefined : shown;
  if (program === "gh") return ghAllowed(args) ? undefined : shown;
  if (!Object.hasOwn(READERS, program)) return shown;
  const flag = args.find((arg) => READERS[program]?.test(arg) || /^--(o$|o=|ou)/.test(arg));
  return flag ? `\`${program} ${flag}\` can change something` : undefined;
}

/** Why the coordinator may not run this line, or undefined when it may. */
export function shellProblem(line: string): string | undefined {
  for (const segment of segments(line)) {
    const problem = segmentProblem(segment);
    if (problem) return problem;
  }
}
