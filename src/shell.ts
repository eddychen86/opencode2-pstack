// Finds the Git and GitHub commands in a shell command line that publish code, or run its checks again.
import { homedir } from "node:os";
import { basename, resolve } from "node:path";

type Word = { text: string; end: number; /** Holds a variable or a substitution, so its value is unknown. */ dynamic: boolean };
export type Segment = { words: Word[]; /** Files that its output goes to. */ writes: string[]; /** Command lines that run as part of this one: substitutions. */ inner: string[]; /** Heredoc text, which a shell would run. */ input: string[] };

export type Merge = {
  kind: "merge";
  dir?: string;
  selector?: string;
  repo?: string;
  /** The pull request comes from a variable. */
  dynamic: boolean;
  flags: string[];
  sha?: string;
  /** Where to insert a flag. Missing when the command runs inside another one. */
  at?: number;
};
export type Push = { kind: "push"; dir?: string; remote?: string; targets: string[]; /** Pushes every branch. */ all: boolean };
export type Create = { kind: "create"; dir?: string; repo?: string; /** Missing when the command line does not hold it. */ title?: string; bodyFile?: string };
/** Runs checks on GitHub again. */
export type Rerun = { kind: "rerun"; dir?: string; repo?: string; run?: string; job?: string };
export type Action = Merge | Push | Create | Rerun | { kind: "commit"; dir?: string } | /** Merges into the branch that is checked out. */ { kind: "local-merge"; dir?: string } | { kind: "unchecked"; what: string };

/** The end of a `$(`, `(`, or backtick group that starts just before `from`. */
function groupEnd(line: string, from: number, close: ")" | "`"): number {
  let depth = 1;
  for (let i = from; i < line.length; i++) {
    const char = line[i];
    if (char === "\\") i++;
    else if (char === "'" && close === ")") i = Math.max(i, line.indexOf("'", i + 1));
    else if (char === close && --depth === 0) return i;
    else if (char === "(" && close === ")") depth++;
  }
  return line.length;
}

/** Splits a command line into simple commands. It understands quotes, escapes, comments, redirects, heredocs, and substitutions. */
export function segments(line: string): Segment[] {
  const found: Segment[] = [];
  let segment: Segment = { words: [], writes: [], inner: [], input: [] };
  let word: { text: string; dynamic: boolean } | undefined;
  /** What the next word is for, when it is not an argument. */
  let target: "file" | "output" | "copy" | "heredoc" | undefined;
  const heredocs: { end: string; segment: Segment }[] = [];
  const open = () => (word ??= { text: "", dynamic: false });
  const closeWord = (end: number) => {
    if (!word) return;
    if (target === "heredoc") heredocs.push({ end: word.text, segment });
    else if (target === "output" || (target === "copy" && !/^(\d+-?|-)$/.test(word.text))) {
      if (word.text !== "/dev/null") segment.writes.push(word.text);
    } else if (!target) segment.words.push({ ...word, end });
    target = undefined;
    word = undefined;
  };
  const closeSegment = (end: number) => {
    closeWord(end);
    if (segment.words.length || segment.inner.length || segment.writes.length) found.push(segment);
    segment = { words: [], writes: [], inner: [], input: [] };
    target = undefined;
  };
  const substitute = (i: number) => {
    const tick = line[i] === "`";
    const from = i + (tick ? 1 : 2);
    const end = groupEnd(line, from, tick ? "`" : ")");
    segment.inner.push(line.slice(from, end));
    open().dynamic = true;
    return end;
  };

  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    const next = line[i + 1];
    if (char === "\\") {
      if (next !== "\n") open().text += next ?? "";
      i++;
    } else if (char === "'") {
      const end = line.indexOf("'", i + 1);
      open().text += line.slice(i + 1, end < 0 ? undefined : end);
      i = end < 0 ? line.length : end;
    } else if (char === '"') {
      open();
      for (i++; i < line.length && line[i] !== '"'; i++) {
        if (line[i] === "\\" && '"\\$`\n'.includes(line[i + 1])) open().text += line[++i] === "\n" ? "" : line[i];
        else if (line[i] === "`" || (line[i] === "$" && line[i + 1] === "(")) i = substitute(i);
        else {
          if (line[i] === "$") open().dynamic = true;
          open().text += line[i];
        }
      }
    } else if (char === "`" || (char === "$" && next === "(")) i = substitute(i);
    else if (char === "$") {
      open().dynamic = next !== "'" && next !== '"';
      if (open().dynamic) open().text += char;
    } else if (char === "#" && !word) {
      const end = line.indexOf("\n", i);
      i = end < 0 ? line.length : end - 1;
    } else if (char === "<" || char === ">" || (char === "&" && next === ">")) {
      if (word && /^\d+$/.test(word.text)) word = undefined;
      closeWord(i);
      const operator = line.slice(i).match(/^[<>&|]+-?/)![0];
      i += operator.length - 1;
      target = /^<<-?$/.test(operator) ? "heredoc" : !operator.includes(">") ? "file" : /^>&-?$/.test(operator) ? "copy" : "output";
    } else if (char === "\n") {
      closeWord(i);
      for (const doc of heredocs.splice(0)) {
        const start = i + 1;
        let end = start;
        while (end < line.length) {
          const stop = line.indexOf("\n", end);
          const text = line.slice(end, stop < 0 ? undefined : stop);
          if (text.replace(/^\t+/, "") === doc.end) break;
          end = stop < 0 ? line.length : stop + 1;
        }
        doc.segment.input.push(line.slice(start, end));
        const stop = line.indexOf("\n", end);
        i = stop < 0 ? line.length : stop;
      }
      closeSegment(i);
    } else if (";&|()".includes(char)) closeSegment(i);
    else if (/\s/.test(char)) closeWord(i);
    else open().text += char;
  }
  closeSegment(line.length);
  return found;
}

const RESERVED = new Set(["if", "then", "elif", "else", "do", "while", "until", "!", "{", "time", "command", "exec", "nohup", "builtin"]);
/** Programs that run the command in their arguments. */
const WRAPPERS = new Set(["env", "sudo", "doas", "timeout", "nice", "xargs", "stdbuf", "caffeinate"]);
const SHELLS = new Set(["sh", "bash", "zsh", "dash", "ksh", "fish", "eval"]);
const PROGRAMS = new Set(["gh", "git", "origin", ...SHELLS]);
const isAssignment = (word: Word) => /^\w+\+?=/.test(word.text);

/** The words from the program on, without what comes before it. */
export function programOf(words: Word[]): Word[] {
  let at = 0;
  while (at < words.length && (RESERVED.has(words[at].text) || isAssignment(words[at]))) at++;
  if (at < words.length && WRAPPERS.has(basename(words[at].text))) {
    const program = words.findIndex((word, index) => index > at && PROGRAMS.has(basename(word.text)));
    return program < 0 ? [] : words.slice(program);
  }
  return words.slice(at);
}

/** Splits arguments into flags and the rest. `valued` names the flags that take the next word. */
function parseArgs(words: Word[], valued: string[]) {
  const flags = new Map<string, string>();
  const rest: Word[] = [];
  for (let i = 0; i < words.length; i++) {
    const { text } = words[i];
    if (text === "--") {
      rest.push(...words.slice(i + 1));
      break;
    }
    if (!text.startsWith("-") || text === "-") rest.push(words[i]);
    else if (text.startsWith("--")) {
      const [, name, value] = text.match(/^(--[^=]*)(?:=([\s\S]*))?$/)!;
      flags.set(name, value ?? (valued.includes(name) ? (words[++i]?.text ?? "") : ""));
    } else {
      for (let at = 1; at < text.length; at++) {
        const name = `-${text[at]}`;
        if (!valued.includes(name)) flags.set(name, "");
        else {
          flags.set(name, text.slice(at + 1).replace(/^=/, "") || (words[++i]?.text ?? ""));
          break;
        }
      }
    }
  }
  return { flags, rest };
}

const MERGE_VALUES = ["-b", "--body", "-F", "--body-file", "-t", "--subject", "-A", "--author-email", "-R", "--repo", "--match-head-commit"];

function mergeOf(words: Word[], top: boolean, dir?: string): Action[] {
  const { flags, rest } = parseArgs(words.slice(1), MERGE_VALUES);
  const [group, verb, selector] = rest;
  if (group?.text !== "pr" || verb?.text !== "merge" || flags.has("--help") || flags.has("-h") || flags.has("--disable-auto")) return [];
  return [
    {
      kind: "merge",
      dir,
      selector: selector?.text,
      repo: flags.get("--repo") ?? flags.get("-R"),
      dynamic: selector?.dynamic ?? false,
      flags: [...flags.keys()],
      sha: flags.get("--match-head-commit"),
      at: top ? verb.end : undefined,
    },
  ];
}

const CREATE_VALUES = "-a --assignee -B --base -b --body -F --body-file -H --head -l --label -m --milestone -p --project --recover -r --reviewer -T --template -t --title -R --repo".split(" ");

function createOf(words: Word[], dir?: string): Action[] {
  const { flags, rest } = parseArgs(words.slice(1), CREATE_VALUES);
  if (rest[0]?.text !== "pr" || !["create", "new"].includes(rest[1]?.text) || flags.has("--help") || flags.has("--web") || flags.has("-w")) return [];
  const get = (long: string, short: string) => flags.get(long) ?? flags.get(short);
  return [{ kind: "create", dir, repo: get("--repo", "-R"), title: get("--title", "-t"), bodyFile: get("--body-file", "-F") }];
}

function rerunOf(words: Word[], dir?: string): Action[] {
  const { flags, rest } = parseArgs(words.slice(1), ["-j", "--job", "-R", "--repo"]);
  if (rest[0]?.text !== "run" || rest[1]?.text !== "rerun" || flags.has("--help")) return [];
  return [{ kind: "rerun", dir, repo: flags.get("--repo") ?? flags.get("-R"), run: rest[2]?.text, job: flags.get("--job") ?? flags.get("-j") }];
}

function apiOf(words: Word[], dir?: string): Action[] {
  const { flags, rest } = parseArgs(words.slice(1), ["-X", "--method", "-f", "--raw-field", "-F", "--field", "-H", "--header", "-q", "--jq", "-t", "--template", "--input", "--hostname", "--cache", "-p", "--preview"]);
  if (rest[0]?.text !== "api") return [];
  const all = words.map((word) => word.text).join(" ");
  const [, repo, kind, id] = all.match(/\brepos\/([^/\s]+\/[^/\s]+)\/actions\/(runs|jobs)\/(\d+)\/rerun/) ?? [];
  if (id) return [{ kind: "rerun", dir, repo: repo.includes("{") ? undefined : repo, ...(kind === "runs" ? { run: id } : { job: id }) }];
  const method = (flags.get("--method") ?? flags.get("-X") ?? "").toUpperCase();
  const isMerge = /\/pulls\/[^/\s]+\/merge\b/.test(all) ? method !== "" && method !== "GET" : /\/merges\b/.test(all) && method !== "GET";
  const isMutation = /mergePullRequest|enablePullRequestAutoMerge|enqueuePullRequest|mergeBranch/.test(all);
  const isAutoMerge = /\/pulls\/[^/\s]+\/ccr\/auto_merge\b/.test(all);
  return isMerge || isMutation || isAutoMerge ? [{ kind: "unchecked", what: "`gh api`" }] : [];
}

function gitOf(words: Word[], dir?: string): Action[] {
  let at = 1;
  for (; words[at]?.text.startsWith("-"); at++) {
    const { text } = words[at];
    if (text === "-C") dir = resolve(dir ?? ".", words[at + 1]?.text ?? "");
    if (["-C", "-c", "--git-dir", "--work-tree", "--namespace"].includes(text)) at++;
  }
  const verb = words[at]?.text;
  if (verb === "commit") return [{ kind: "commit", dir }];
  if (verb === "merge") return [{ kind: "local-merge", dir }];
  if (verb !== "push") return [];
  const { flags, rest } = parseArgs(words.slice(at + 1), ["-o", "--push-option", "--receive-pack", "--exec", "--repo"]);
  if (flags.has("--dry-run") || flags.has("-n")) return [];
  const [remote, ...refs] = rest.map((word) => word.text);
  if (!refs.length && flags.has("--tags")) return [];
  const targets = refs.map((ref) => ref.replace(/^\+/, "").split(":").at(-1)!.replace(/^refs\/heads\//, ""));
  return [{ kind: "push", dir, remote: remote ?? flags.get("--repo"), targets, all: ["--all", "--mirror", "--branches"].some((flag) => flags.has(flag)) }];
}

/** Every command in the line that merges, pushes, commits, opens a pull request, or runs checks again. `top` is false inside another command, where the line cannot be changed. */
export function actionsIn(line: string, dir?: string, top = true, depth = 0): Action[] {
  if (depth > 5) return [];
  const nested = (text: string) => actionsIn(text, dir, false, depth + 1);
  return segments(line).flatMap(({ words, inner, input }) => {
    const found = inner.flatMap(nested);
    const program = programOf(words);
    const name = basename(program[0]?.text ?? "");
    if (name === "cd" && program[1] && !program[1].dynamic) dir = resolve(dir ?? ".", program[1].text.replace(/^~(?=\/|$)/, homedir()));
    if (name === "gh") found.push(...mergeOf(program, top, dir), ...createOf(program, dir), ...rerunOf(program, dir), ...apiOf(program, dir));
    if (name === "origin") found.push(...mergeOf(program, top).map(() => ({ kind: "unchecked" as const, what: "`origin`" })));
    if (name === "git") found.push(...gitOf(program, dir));
    if (SHELLS.has(name)) found.push(...(name === "eval" ? [program.slice(1).map((word) => word.text).join(" ")] : program.slice(1).map((word) => word.text)).flatMap(nested), ...input.flatMap(nested));
    return found;
  });
}

/** The line with this flag right after `gh pr merge`. */
export const withFlag = (line: string, at: number, flag: string) => `${line.slice(0, at)} ${flag}${line.slice(at)}`;
