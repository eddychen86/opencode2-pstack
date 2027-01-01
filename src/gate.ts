// Stops a merge until another agent has verified the code that would land.
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { resolve } from "node:path";
import type { Plugin } from "@opencode/plugin";
import { currentVerdict, evidenceFolder, evidenceProblem, isPass, keepEvidence, type Submission, submissionProblem, type Verdict, writeRecord } from "./evidence.ts";
import { type Change, checksProblem, currentBranch, defaultBranch, findPullRequest, readChange, readFileAt, run } from "./github.ts";
import { PROJECT_FILE, readGate } from "./settings.ts";
import { type Action, actionsIn, type Merge, type Push, withFlag } from "./shell.ts";

type Context = Parameters<Parameters<typeof Plugin.define>[0]["setup"]>[0];
type Skip = { patch: string; reason: string; at: string };

const HOUR = 3_600_000;
/** Merge tools of MCP servers, such as `github_merge_pull_request`. */
const MERGE_TOOL = /(^|[_.-])(merge_?pull_?request|enable_?pull_?request_?auto_?merge)$/i;
export const WRITE_TOOLS = ["edit", "write", "patch"];
const message = (error: unknown) => (error instanceof Error ? error.message : String(error));
const keyOf = ({ repo, number }: Pick<Change, "repo" | "number">) => `gate:${repo}#${number}`;

/** The pull request that a verifier's brief names on its `PR: <number or URL>` line. */
export const pullRequestOf = (brief: string) => brief.match(/^PR:[ \t]*`?#?(\d+|https?:\/\/\S+?)`?[ \t]*$/m)?.[1];

export function createGate(ctx: Context, { userFile, data, tell }: { userFile: string; data: string; tell: (sessionID: string, text: string) => Promise<unknown> }) {
  const directoryOf = async (sessionID: string) => (await ctx.session.get({ sessionID })).location.directory;
  const userLayer = () => ({ name: `\`${userFile}\``, text: existsSync(userFile) ? readFileSync(userFile, "utf8") : undefined });

  /** The settings that count for a merge into this commit. A pull request cannot relax them, because its own copy is not read. */
  async function settingsAt(cwd: string, commit: string) {
    const text = await readFileAt(cwd, commit, PROJECT_FILE).catch(() => undefined);
    return readGate([userLayer(), { name: `\`${PROJECT_FILE}\` on the target branch`, text }]);
  }

  /** Every value under this prefix. */
  async function stored<T>(prefix: string): Promise<T[]> {
    const values: T[] = [];
    for (let after: string | undefined; ; ) {
      const { entries, next } = await ctx.storage.scan({ prefix, ...(after ? { after } : {}) });
      values.push(...entries.map(({ value }) => value as T));
      if (!next) return values;
      after = next;
    }
  }
  const verdictsOn = (change: Change) => stored<Verdict>(`${keyOf(change)}:verdict:`);
  const isSkipped = async (change: Change) => (await stored<Skip>(`${keyOf(change)}:skip:`)).some(({ patch }) => patch === change.patch);

  const findChange = async (cwd: string, selector?: string, repo?: string) => readChange(cwd, await findPullRequest(cwd, selector, repo));

  /** What stands between this change and its merge, or undefined when it may merge. */
  async function changeProblem(change: Change): Promise<{ why: string; next?: string } | undefined> {
    const verdict = currentVerdict(await verdictsOn(change), change);
    if (!verdict) return { why: (await verdictsOn(change)).length ? "its code changed after the last verdict" : "no verifier has checked it" };
    if (!isPass(verdict)) return { why: `its last verdict is FAIL: ${verdict.report.replace(/\.\s*$/, "")}`, next: "Fix it, then have it verified again." };
    const checks = verdict.sha === change.headRefOid ? undefined : checksProblem(change);
    if (checks) return { why: `it was rebased after the verdict, and ${checks}`, next: "The verdict still counts, so merge once they pass." };
    const evidence = evidenceProblem(verdict);
    return evidence ? { why: evidence } : undefined;
  }

  const refuse = (what: string, why: string, next: string) => new Error(`pstack stopped ${what}: ${why}. ${next}`);

  /** Stops the call, or only warns, as the settings say. */
  async function settle(sessionID: string, merge: "block" | "warn" | "off", error: Error) {
    if (merge === "off") return;
    if (merge === "block") throw error;
    await tell(sessionID, `Warning only, because \`gate.merge\` is "warn". ${error.message}`);
  }

  async function checkMerge(sessionID: string, cwd: string, line: string, action: Merge): Promise<string> {
    const own = "Run `gh pr merge <number>` as a direct command, with the number written out";
    let change: Change;
    try {
      if (action.dynamic) throw new Error("the pull request comes from a variable");
      if (action.at === undefined) throw new Error("the merge runs inside another command");
      change = await findChange(cwd, action.selector, action.repo);
    } catch (error) {
      // Without the target branch, the project's settings on the default branch decide.
      await settle(sessionID, (await localSettings(cwd)).gate.merge, refuse("this merge", `it cannot check the pull request, because ${message(error)}`, `${own}.`));
      return line;
    }
    const { gate, problems } = await settingsAt(cwd, change.base);
    if (gate.merge === "off") return line;
    const name = `the merge of PR ${change.number}`;
    const escape = `Only the user can let it through, with \`/pstack:skip-gate ${change.number}\`.`;
    const stop = async (why: string, next: string) => {
      await settle(sessionID, gate.merge, refuse(name, why, next));
      return line;
    };
    if (problems.length) return stop(`its settings have a problem. ${problems.join(" ").replace(/\.$/, "")}`, "Correct it, then try again.");
    if (action.flags.includes("--auto")) return stop("`--auto` can land a later commit that nobody verified", "Wait for its checks, and leave the flag out.");
    if (action.flags.includes("--admin")) return stop("`--admin` goes around the rules on GitHub", "Leave the flag out.");
    if (action.sha && action.sha !== change.headRefOid) return stop(`\`--match-head-commit\` names another commit than its head \`${change.headRefOid}\``, "Leave the flag out.");
    const problem = (await isSkipped(change)) ? undefined : await changeProblem(change);
    if (problem) return stop(problem.why, `${problem.next ?? `Start \`pstack:verifier\` with the line \`PR: ${change.url}\` in its brief, and merge after its PASS.`} ${escape}`);
    return action.sha ? line : withFlag(line, action.at!, `--match-head-commit ${change.headRefOid}`);
  }

  /** The settings on the default branch, for a call that names no pull request. */
  async function localSettings(cwd: string) {
    const branch = await defaultBranch(cwd).catch(() => undefined);
    const commit = branch && (await run("git", ["rev-parse", `refs/remotes/origin/${branch}`], cwd).catch(() => "")).trim();
    return commit ? settingsAt(cwd, commit) : readGate([userLayer()]);
  }

  /** The Git folder that all worktrees of a repository share. */
  const repositoryOf = (cwd: string) => run("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], cwd).then((path) => realpathSync(path.trim()), () => cwd);
  const pushKey = async (cwd: string) => `gate:push:${await repositoryOf(cwd)}`;

  async function checkPush(sessionID: string, { dir, remote, targets, all }: Push) {
    const branch = await defaultBranch(dir!, remote).catch(() => undefined);
    if (!branch) return;
    const own = await currentBranch(dir!);
    const goesThere = all || (targets.length ? targets.some((target) => (["HEAD", "@"].includes(target) ? own : target) === branch) : own === branch);
    if (!goesThere) return;
    const { gate } = await localSettings(dir!);
    if (gate.merge === "off") return;
    const key = await pushKey(dir!);
    const allowed = (await ctx.storage.get(key)) as Skip | undefined;
    if (allowed) await ctx.storage.remove(key);
    if (allowed && Date.now() - Date.parse(allowed.at) < HOUR) return;
    const next = "Push a branch and open a pull request. Only the user can let one push through, with `/pstack:skip-gate push`.";
    await settle(sessionID, gate.merge, refuse(`this push to \`${branch}\``, "it would land code that nobody verified", next));
  }

  async function checkShell(sessionID: string, agent: string, input: { command: string; workdir?: unknown }, isVerifier: boolean): Promise<string> {
    const home = await directoryOf(sessionID);
    const cwd = typeof input.workdir === "string" ? resolve(home, input.workdir) : home;
    const actions: Action[] = actionsIn(input.command, cwd);
    // A verifier may still commit in a scratch repository that its test needs.
    const isOwn = async (action: Action) => !("dir" in action) || (await repositoryOf(action.dir!)) === (await repositoryOf(home));
    if (isVerifier && (await Promise.all(actions.map(isOwn))).includes(true)) throw new Error(`pstack stopped this command: \`${agent}\` checks code, and never commits, pushes, or merges. Report what you found instead.`);
    const merges = actions.filter((action) => action.kind === "merge");
    if (merges.length > 1) await settle(sessionID, (await localSettings(cwd)).gate.merge, refuse("this command", "it merges more than one pull request", "Run one `gh pr merge` per call."));
    let line = input.command;
    for (const action of actions) {
      if (action.kind === "push") await checkPush(sessionID, action);
      if (action.kind === "unchecked") await stopUnchecked(sessionID, cwd, action.what);
      if (action.kind === "merge" && merges.length === 1) line = await checkMerge(sessionID, cwd, line, action);
    }
    return line;
  }

  const stopUnchecked = async (sessionID: string, cwd: string, what: string) =>
    settle(sessionID, (await localSettings(cwd)).gate.merge, refuse("this merge", `it cannot check a merge through ${what}`, "Use `gh pr merge <number>`."));

  return {
    /** Checks one tool call. Gives the input to run with, or throws to stop the call. */
    async check({ sessionID, agent, tool, input, isVerifier }: { sessionID: string; agent: string; tool: string; input: unknown; isVerifier: boolean }): Promise<unknown> {
      if (isVerifier && WRITE_TOOLS.includes(tool)) throw new Error(`pstack stopped this call: \`${agent}\` never changes a file. Write evidence with \`shell\`, outside the repository.`);
      if (MERGE_TOOL.test(tool)) await stopUnchecked(sessionID, await directoryOf(sessionID), `\`${tool}\``);
      const { command } = (input ?? {}) as { command?: unknown };
      if (tool !== "shell" || typeof command !== "string" || !/\b(gh|git|origin)\b/.test(command.replace(/["'\\]/g, ""))) return input;
      const checked = await checkShell(sessionID, agent, input as { command: string }, isVerifier);
      return checked === command ? input : { ...(input as object), command: checked };
    },

    /** Notes that a verifier started, for the state that `/pstack:evidence` shows. */
    async noteVerifier(sessionID: string, brief: string) {
      const selector = pullRequestOf(brief);
      if (!selector) return;
      const pr = await findChange(await directoryOf(sessionID), selector);
      await ctx.storage.set(`${keyOf(pr)}:verifying`, { sessionID, patch: pr.patch, at: new Date().toISOString() });
    },

    async submit(submission: Submission, sessionID: string): Promise<string> {
      const cwd = await directoryOf(sessionID);
      const problem = submissionProblem(submission);
      if (problem) throw new Error(`pstack did not record the verdict: ${problem}.`);
      const change = await findChange(cwd, submission.pr.replace(/^#/, ""));
      const head = (await run("git", ["rev-parse", "HEAD"], cwd)).trim();
      if (head !== change.headRefOid) throw new Error(`pstack did not record the verdict: this folder is at \`${head}\`, and the head of PR ${change.number} is \`${change.headRefOid}\`. Check out that commit, and verify it.`);
      const edited = (await run("git", ["status", "--porcelain", "--untracked-files=no"], cwd)).trim();
      if (edited) throw new Error(`pstack did not record the verdict: tracked files differ from the commit, so you did not verify the code that would land.\n${edited}`);
      const { model } = await ctx.session.get({ sessionID });
      const at = new Date().toISOString();
      const folder = evidenceFolder(data, change, at);
      const { pr: _, evidence, ...rest } = submission;
      const verdict: Verdict = {
        ...rest,
        sha: head,
        patch: change.patch,
        base: change.baseRefName,
        sessionID,
        ...(model ? { model: `${model.providerID}/${model.id}` } : {}),
        at,
        evidence: keepEvidence(folder, evidence),
      };
      writeRecord(folder, verdict);
      await ctx.storage.set(`${keyOf(change)}:verdict:${at}:${randomUUID()}`, verdict);
      return `Recorded ${verdict.result} on PR ${change.number} at ${head}. The evidence is in ${folder}. It stays on this machine, so describe it in the PR comment, and do not upload it.`;
    },

    async describe(sessionID: string, selector: string): Promise<string> {
      const cwd = await directoryOf(sessionID);
      const change = await findChange(cwd, selector.replace(/^#/, "") || undefined);
      const verdicts = await verdictsOn(change);
      const verdict = currentVerdict(verdicts, change);
      const verifying = (await ctx.storage.get(`${keyOf(change)}:verifying`)) as { sessionID: string; patch: string; at: string } | undefined;
      const problem = await changeProblem(change);
      const isVerifying = !verdict && verifying?.patch === change.patch;
      const state = change.state !== "OPEN" ? change.state.toLowerCase() : isVerifying ? "being verified" : problem ? "in development" : "waiting for approval";
      const lines = [`PR ${change.number}, ${change.title}: ${state}`, change.url];
      if (change.state === "OPEN" && problem) lines.push(`Not ready to merge: ${problem.why}.`);
      if (isVerifying) lines.push(`Verifier: session ${verifying.sessionID}, since ${verifying.at}`);
      if (verdict) {
        lines.push(`Verdict: ${verdict.result} at ${verdict.sha.slice(0, 7)}, ${verdict.at}, session ${verdict.sessionID}${verdict.model ? `, ${verdict.model}` : ""}`, verdict.report);
        lines.push(...verdict.evidence.map(({ type, path }) => `- ${type}: ${path}`));
      }
      if (await isSkipped(change)) lines.push("The user let this content through without a verdict.");
      return lines.join("\n");
    },

    /** Lets one pull request, or one push to the default branch, through. Only a user command calls this. */
    async skip(sessionID: string, what: string, reason: string): Promise<string> {
      const cwd = await directoryOf(sessionID);
      const at = new Date().toISOString();
      if (what === "push") {
        await ctx.storage.set(await pushKey(cwd), { patch: "", reason, at });
        return "pstack lets the next push to the default branch of this repository through, for one hour.";
      }
      const change = await findChange(cwd, what.replace(/^#/, ""));
      await ctx.storage.set(`${keyOf(change)}:skip:${at}`, { patch: change.patch, reason, at });
      return `pstack lets PR ${change.number} merge without a verdict, as long as its code stays as it is now.`;
    },

    /** What a verifier needs to know from the settings. */
    async driver(sessionID: string) {
      return (await localSettings(await directoryOf(sessionID))).gate.uiDriver;
    },
  };
}
