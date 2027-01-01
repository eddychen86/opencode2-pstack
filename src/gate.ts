// Stops a merge until another agent has verified the code that would land, and the user has approved it when it is sensitive.
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { resolve } from "node:path";
import type { Plugin } from "@opencode/plugin";
import { GUARD_PREFIX, isBugFix, issuesOf, sensitiveFiles } from "./boundaries.ts";
import { currentVerdict, evidenceFolder, evidenceProblem, isPass, keepEvidence, lintProblem, missingAnswer, surfaceProblem, type Submission, submissionProblem, type Verdict, writeRecord } from "./evidence.ts";
import { attemptOf, BRANCH, branchWork, type Change, checksProblem, currentBranch, defaultBranch, findPullRequest, listPullRequests, nameOf, neededChecks, readBranch, readChange, readFileAt, repoOf, run } from "./github.ts";
import { projectOf } from "./log.ts";
import { type Gate, type Mode, PROJECT_FILE, type Settings, readSettings } from "./settings.ts";
import { type Action, actionsIn, type Merge, type Push, type Rerun, withFlag } from "./shell.ts";

type Context = Parameters<Parameters<typeof Plugin.define>[0]["setup"]>[0];
/** What the user let through: this content, and no other. */
type Grant = { patch: string; reason: string; at: string };
type Event = { at: string; what: string };
/** What still stands between a change and its merge. `approval` means that only the user's approval is missing. */
type Problem = { why: string; next?: string; approval?: true };

const HOUR = 3_600_000;
/** Merge tools of MCP servers, such as `github_merge_pull_request`. */
const MERGE_TOOL = /(^|[_.-])(merge_?pull_?request|enable_?pull_?request_?auto_?merge)$/i;
const CREATE_TOOL = /(^|[_.-])create_?pull_?request$/i;
export const WRITE_TOOLS = ["edit", "write", "patch"];
const message = (error: unknown) => (error instanceof Error ? error.message : String(error));
const keyOf = ({ repo, number }: Pick<Change, "repo" | "number">) => `gate:${repo}#${number}`;

/** The pull request that a verifier's brief names on its `PR: <number or URL>` line. */
export const pullRequestOf = (brief: string) => brief.match(/^PR:[ \t]*`?#?(\d+|https?:\/\/\S+?|branch:\S+?)`?[ \t]*$/m)?.[1];

export function createGate(ctx: Context, { userFile, data, tell, passed, isNoodle }: { userFile: string; data: string; /** Runs after a pass is recorded. */ passed: (change: Change, settings: Settings, sessionID: string) => void; /** True while noodle mode runs in this repository. */ isNoodle: (repository: string) => Promise<boolean>; tell: (sessionID: string, text: string) => Promise<unknown> }) {
  const directoryOf = async (sessionID: string) => (await ctx.session.get({ sessionID })).location.directory;
  const userLayer = () => ({ name: `\`${userFile}\``, isUser: true, text: existsSync(userFile) ? readFileSync(userFile, "utf8") : undefined });

  /** The settings that count for a merge into this commit. A pull request cannot relax them, because its own copy is not read. */
  async function settingsAt(cwd: string, commit: string) {
    const text = await readFileAt(cwd, commit, PROJECT_FILE).catch(() => undefined);
    return readSettings([userLayer(), { name: `\`${PROJECT_FILE}\` on the target branch`, text }]);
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
  const isGranted = async (change: Change, kind: "skip" | "approval") => (await stored<Grant>(`${keyOf(change)}:${kind}:`)).some(({ patch }) => patch === change.patch);

  const findChange = async (cwd: string, selector?: string, repo?: string) =>
    selector?.startsWith(BRANCH) ? readBranch(cwd, selector.slice(BRANCH.length), await projectOf(cwd)) : readChange(cwd, await findPullRequest(cwd, selector, repo));

  /** Why this change is sensitive. A verifier's mark stays on the pull request, whatever changes later. */
  async function sensitiveIn(change: Change, { sensitivePaths }: Gate): Promise<string[]> {
    const marks = (await verdictsOn(change)).flatMap(({ sensitive, lint }) => [...(sensitive ? [`the verifier says: ${sensitive}`] : []), ...(lint?.weakened ? [`it weakens the lint rules: ${lint.weakened}`] : [])]);
    const guard = change.headRefName?.startsWith(GUARD_PREFIX) ? ["it adds a guard against a repeated mistake, and the user decides on those"] : [];
    return [...guard, ...sensitiveFiles(change.files, sensitivePaths).map((file) => `\`${file}\``), ...new Set(marks)];
  }

  async function verdictProblem(change: Change): Promise<Problem | undefined> {
    const verdicts = await verdictsOn(change);
    const verdict = currentVerdict(verdicts, change);
    if (!verdict) return { why: verdicts.length ? "its code changed after the last verdict" : "no verifier has checked it" };
    if (!isPass(verdict)) return { why: `its last verdict is FAIL: ${verdict.report.replace(/\.\s*$/, "")}`, next: "Fix it, then have it verified again." };
    const evidence = evidenceProblem(verdict);
    return evidence ? { why: evidence } : undefined;
  }

  async function ciProblem(cwd: string, change: Change, { ciReruns }: Gate): Promise<Problem | undefined> {
    if (!checksProblem(change)) return;
    const why = checksProblem({ statusCheckRollup: await neededChecks(cwd, change) });
    if (!why) return;
    if (why.includes("running")) return { why, next: "The verdict still counts, so merge once they pass." };
    return { why, next: `Find the cause and fix it. When you have reason to think that the check is unreliable, run it again, ${ciReruns === 1 ? "once" : `at most ${ciReruns} times`}. When it still fails, leave the pull request to the user, and go on with other work.` };
  }

  /** What stands between this change and its merge, or undefined when it may merge. */
  async function changeProblem(cwd: string, change: Change, gate: Gate): Promise<Problem | undefined> {
    const problem = (await isGranted(change, "skip")) ? undefined : ((await verdictProblem(change)) ?? (await ciProblem(cwd, change, gate)));
    if (problem) return problem;
    const sensitive = await sensitiveIn(change, gate);
    if (!sensitive.length || (await isGranted(change, "approval"))) return;
    return {
      why: `it is sensitive, and the user has not approved it (${sensitive.join(", ")})`,
      next: `Only the user can, with \`/pstack:approve ${change.number}\`. A go-ahead in the chat does not count. Tell the user, and go on with other work.`,
      approval: true,
    };
  }

  const refuse = (what: string, why: string, next: string) => Object.assign(new Error(`pstack stopped ${what}: ${why}. ${next}`), { summary: `Stopped ${what}: ${why}` });

  /** Notes what happened, for the list that `/pstack:review` shows. */
  const note = async (cwd: string, what: string) => {
    const at = new Date().toISOString();
    await ctx.storage.set(`gate:log:${await repositoryOf(cwd)}:${at}:${randomUUID()}`, { at, what } satisfies Event);
  };

  /** Stops the call, or only warns, as the setting says. */
  async function settle(sessionID: string, cwd: string, mode: Mode, error: ReturnType<typeof refuse>, setting = "merge") {
    if (mode === "off") return;
    if (mode === "warn") return void (await tell(sessionID, `Warning only, because \`gate.${setting}\` is "warn". ${error.message}`));
    await note(cwd, error.summary).catch(() => {});
    throw error;
  }

  /** No setting and no approval changes this one, because the user is the one who merges what noodle mode makes. */
  const noodleStop = (what: string) => refuse(what, "noodle mode runs in this project, and only the user merges then", "Leave it for them, on GitHub or in a terminal, and go on with other work.");

  async function checkMerge(sessionID: string, cwd: string, line: string, action: Merge): Promise<string> {
    cwd = action.dir ?? cwd;
    const own = "Run `gh pr merge <number>` as a direct command, with the number written out";
    let change: Change;
    try {
      if (action.dynamic) throw new Error("the pull request comes from a variable");
      if (action.at === undefined) throw new Error("the merge runs inside another command");
      change = await findChange(cwd, action.selector, action.repo);
    } catch (error) {
      // Without the target branch, the project's settings on the default branch decide.
      await settle(sessionID, cwd, (await localSettings(cwd)).gate.merge, refuse("this merge", `it cannot check the pull request, because ${message(error)}`, `${own}.`));
      return line;
    }
    if (await isNoodle(await repositoryOf(cwd))) throw noodleStop(`the merge of ${nameOf(change)}`);
    const { gate, problems } = await settingsAt(cwd, change.base);
    if (gate.merge === "off") return line;
    const name = `the merge of PR ${change.number}`;
    const escape = `Only the user can let it through, with \`/pstack:skip-gate ${change.number}\`.`;
    const stop = async (why: string, next: string) => {
      await settle(sessionID, cwd, gate.merge, refuse(name, why, next));
      return line;
    };
    if (problems.length) return stop(`its settings have a problem. ${problems.join(" ").replace(/\.$/, "")}`, "Correct it, then try again.");
    if (action.flags.includes("--auto")) return stop("`--auto` can land a later commit that nobody verified", "Wait for its checks, and leave the flag out.");
    if (action.flags.includes("--admin")) return stop("`--admin` goes around the rules on GitHub", "Leave the flag out.");
    if (action.sha && action.sha !== change.headRefOid) return stop(`\`--match-head-commit\` names another commit than its head \`${change.headRefOid}\``, "Leave the flag out.");
    const problem = await changeProblem(cwd, change, gate);
    if (problem?.approval) return stop(problem.why, problem.next!);
    if (problem) return stop(problem.why, `${problem.next ?? `Start \`pstack:verifier\` with the line \`PR: ${change.url}\` in its brief, and merge after its PASS.`} ${escape}`);
    return action.sha ? line : withFlag(line, action.at!, `--match-head-commit ${change.headRefOid}`);
  }

  /** The settings on the default branch, for a call that names no pull request. */
  async function localSettings(cwd: string) {
    const branch = await defaultBranch(cwd).catch(() => undefined);
    const commit = branch && (await run("git", ["rev-parse", `refs/remotes/origin/${branch}`], cwd).catch(() => "")).trim();
    return commit ? settingsAt(cwd, commit) : readSettings([userLayer()]);
  }

  /** The Git folder that all worktrees of a repository share. */
  const repositoryOf = (cwd: string) => run("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], cwd).then((path) => realpathSync(path.trim()), () => cwd);
  const isMainCheckout = (cwd: string) => run("git", ["rev-parse", "--path-format=absolute", "--git-dir"], cwd).then(async (path) => realpathSync(path.trim()) === (await repositoryOf(cwd)), () => false);
  const pushKey = async (cwd: string) => `gate:push:${await repositoryOf(cwd)}`;

  async function checkPush(sessionID: string, { dir, remote, targets, all }: Push) {
    const branch = await defaultBranch(dir!, remote).catch(() => undefined);
    if (!branch) return;
    const own = await currentBranch(dir!);
    const goesThere = all || (targets.length ? targets.some((target) => (["HEAD", "@"].includes(target) ? own : target) === branch) : own === branch);
    if (!goesThere) return;
    if (await isNoodle(await repositoryOf(dir!))) throw noodleStop(`this push to \`${branch}\``);
    const { gate } = await localSettings(dir!);
    if (gate.merge === "off") return;
    const key = await pushKey(dir!);
    const allowed = (await ctx.storage.get(key)) as Grant | undefined;
    if (allowed) await ctx.storage.remove(key);
    if (allowed && Date.now() - Date.parse(allowed.at) < HOUR) return;
    const next = "Push a branch and open a pull request. Only the user can let one push through, with `/pstack:skip-gate push`.";
    await settle(sessionID, dir!, gate.merge, refuse(`this push to \`${branch}\``, "it would land code that nobody verified", next));
  }

  /** What to add to the result of a call that goes through. */
  const remarks = new Map<string, string>();
  const remark = (callID: string, text?: string) => void (text && remarks.set(callID, text));

  /** Stops a second pull request for the same bug, and names the open ones that touch the same files. */
  async function checkCreate(sessionID: string, cwd: string, { title, text, repo }: { title?: string; text: string; repo?: string }): Promise<string | undefined> {
    const { gate } = await localSettings(cwd);
    if (gate.onePrPerBug === "off") return;
    const work = await branchWork(cwd);
    if (!isBugFix(title && !title.startsWith("$") ? title : work.subject)) return;
    const own = await run("gh", ["repo", "view", ...(repo ? [repo] : []), "--json", "nameWithOwner", "--jq", ".nameWithOwner"], cwd).then((name) => name.trim(), () => undefined);
    const issues = issuesOf({ title: title ?? work.subject, text: `${text}\n${work.messages}`, repo: own });
    // When the list fails, `gh pr create` fails for the same reason, and says why.
    const list = (field: "body" | "files") => listPullRequests(cwd, "open", ["number", "url", "title", field], { repo }).catch(() => []);
    if (issues.length) {
      const open = await list("body");
      const same = open.find((pr) => issuesOf({ title: pr.title, text: pr.body, repo: own }).some((issue) => issues.includes(issue)));
      if (same) await settle(sessionID, cwd, gate.onePrPerBug, refuse("this pull request", `${same.url} is already open for the same issue`, "One bug gets one pull request, so go on in that one."), "onePrPerBug");
      return;
    }
    const near = (await list("files")).filter((pr) => pr.files?.some(({ path }) => work.files.includes(path)));
    if (near.length) return `pstack: these open pull requests touch the same files: ${near.map(({ url, title }) => `${url} (${title})`).join(", ")}. If one of them is about the same bug, close the new one and go on there.`;
  }

  async function checkRerun(sessionID: string, cwd: string, action: Rerun) {
    if (!action.run && !action.job) return;
    const { gate } = await localSettings(cwd);
    // When GitHub does not know the run, the command itself says so.
    const attempt = await attemptOf(cwd, action).catch(() => 0);
    if (attempt <= gate.ciReruns) return;
    const times = attempt === 2 ? "once" : `${attempt - 1} times`;
    await settle(sessionID, cwd, gate.merge, refuse("this rerun", gate.ciReruns ? `these checks already ran again ${times}` : "`gate.ciReruns` is 0", "Fix the cause. When you cannot, leave the pull request to the user, and go on with other work."));
  }

  async function checkShell(sessionID: string, callID: string, agent: string, input: { command: string; workdir?: unknown }, isVerifier: boolean): Promise<string> {
    const home = await directoryOf(sessionID);
    const cwd = typeof input.workdir === "string" ? resolve(home, input.workdir) : home;
    const actions: Action[] = actionsIn(input.command, cwd);
    // A verifier may still commit in a scratch repository that its test needs.
    const isOwn = async (action: Action) => (action.kind !== "push" && action.kind !== "commit") || (await repositoryOf(action.dir!)) === (await repositoryOf(home));
    if (isVerifier && (await Promise.all(actions.map(isOwn))).includes(true)) throw new Error(`pstack stopped this command: \`${agent}\` checks code, and never commits, pushes, or merges. Report what you found instead.`);
    const merges = actions.filter((action) => action.kind === "merge");
    if (merges.length > 1) await settle(sessionID, cwd, (await localSettings(cwd)).gate.merge, refuse("this command", "it merges more than one pull request", "Run one `gh pr merge` per call."));
    let line = input.command;
    for (const action of actions) {
      if (action.kind === "push") await checkPush(sessionID, action);
      if (action.kind === "local-merge" && (await isNoodle(await repositoryOf(action.dir!))) && (await isMainCheckout(action.dir!))) throw noodleStop("this merge");
      if (action.kind === "rerun") await checkRerun(sessionID, action.dir!, action);
      if (action.kind === "create") {
        const file = action.bodyFile && action.bodyFile !== "-" ? resolve(action.dir!, action.bodyFile) : undefined;
        const body = file && existsSync(file) ? readFileSync(file, "utf8") : "";
        remark(callID, await checkCreate(sessionID, action.dir!, { ...action, text: `${input.command}\n${body}` }));
      }
      if (action.kind === "unchecked") await stopUnchecked(sessionID, cwd, action.what);
      if (action.kind === "merge" && merges.length === 1) line = await checkMerge(sessionID, cwd, line, action);
    }
    return line;
  }

  const stopUnchecked = async (sessionID: string, cwd: string, what: string) => {
    if (await isNoodle(await repositoryOf(cwd))) throw noodleStop("this merge");
    await settle(sessionID, cwd, (await localSettings(cwd)).gate.merge, refuse("this merge", `it cannot check a merge through ${what}`, "Use `gh pr merge <number>`."));
  };

  const notesOf = ({ noRecording, bombadil, lint, noLint }: Verdict) => [
    ...(noRecording ? [`No recording: ${noRecording}`] : []),
    ...(bombadil ? [`Bombadil: ${bombadil}`] : []),
    ...(lint ? [`Lint violations: ${lint.base === undefined ? "" : `${lint.base} before, `}${lint.head} now (\`${lint.command}\`)`] : []),
    ...(noLint ? [`No lint: ${noLint}`] : []),
  ];
  const describeVerdict = (verdict: Verdict) => {
    const { result, sha, at, sessionID, model, report, evidence } = verdict;
    return [
      `Verdict: ${result} at ${sha.slice(0, 7)}, ${at}, session ${sessionID}${model ? `, ${model}` : ""}`,
      report,
      ...notesOf(verdict),
      ...evidence.map(({ type, path }) => `- ${type}: ${path}`),
    ];
  };

  return {
    /** Checks one tool call. Gives the input to run with, or throws to stop the call. */
    async check({ id, sessionID, agent, tool, input, isVerifier }: { id: string; sessionID: string; agent: string; tool: string; input: unknown; isVerifier: boolean }): Promise<unknown> {
      if (isVerifier && WRITE_TOOLS.includes(tool)) throw new Error(`pstack stopped this call: \`${agent}\` never changes a file. Write evidence with \`shell\`, outside the repository.`);
      if (MERGE_TOOL.test(tool)) await stopUnchecked(sessionID, await directoryOf(sessionID), `\`${tool}\``);
      if (CREATE_TOOL.test(tool)) {
        const { title, body } = (input ?? {}) as { title?: unknown; body?: unknown };
        remark(id, await checkCreate(sessionID, await directoryOf(sessionID), { title: String(title ?? ""), text: String(body ?? "") }));
      }
      const { command } = (input ?? {}) as { command?: unknown };
      if (tool !== "shell" || typeof command !== "string" || !/\b(gh|git|origin)\b/.test(command.replace(/["'\\]/g, ""))) return input;
      const checked = await checkShell(sessionID, id, agent, input as { command: string }, isVerifier);
      return checked === command ? input : { ...(input as object), command: checked };
    },

    /** The remark on this call, once. */
    takeRemark(callID: string) {
      const text = remarks.get(callID);
      remarks.delete(callID);
      return text;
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
      const hasNoodle = await isNoodle(await repositoryOf(cwd));
      const problem = submissionProblem(submission, hasNoodle);
      if (problem) throw new Error(`pstack did not record the verdict: ${problem}.`);
      const change = await findChange(cwd, submission.pr.replace(/^#/, ""));
      const head = (await run("git", ["rev-parse", "HEAD"], cwd)).trim();
      if (head !== change.headRefOid) throw new Error(`pstack did not record the verdict: this folder is at \`${head}\`, and the head of ${nameOf(change)} is \`${change.headRefOid}\`. Check out that commit, and verify it.`);
      const edited = (await run("git", ["status", "--porcelain", "--untracked-files=no"], cwd)).trim();
      if (edited) throw new Error(`pstack did not record the verdict: tracked files differ from the commit, so you did not verify the code that would land.\n${edited}`);
      const settings = await settingsAt(cwd, change.base);
      const checksScreens = hasNoodle || settings.gate.uiRecording || settings.gate.bombadil;
      const missing = (checksScreens ? surfaceProblem(submission, change.files) : undefined) ?? missingAnswer(submission, settings.gate) ?? (settings.gate.noNewLintViolations ? lintProblem(submission) : undefined);
      if (missing) throw new Error(`pstack did not record the verdict: ${missing}.`);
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
      if (isPass(verdict)) passed(change, settings, sessionID);
      return `Recorded ${verdict.result} on ${nameOf(change)} at ${head}. The evidence is in ${folder}. It stays on this machine, so describe it in the PR comment, and do not upload it.`;
    },

    async describe(sessionID: string, selector: string): Promise<string> {
      const cwd = await directoryOf(sessionID);
      const change = await findChange(cwd, selector.replace(/^#/, "") || undefined);
      const { gate } = await settingsAt(cwd, change.base);
      const verdict = currentVerdict(await verdictsOn(change), change);
      const verifying = (await ctx.storage.get(`${keyOf(change)}:verifying`)) as { sessionID: string; patch: string; at: string } | undefined;
      const isOpen = change.state === "OPEN";
      const problem = isOpen ? await changeProblem(cwd, change, gate) : undefined;
      const isVerifying = !verdict && verifying?.patch === change.patch;
      const state = !isOpen ? change.state.toLowerCase() : isVerifying ? "being verified" : problem && !problem.approval ? "in development" : "waiting for approval";
      const lines = [`PR ${change.number}, ${change.title}: ${state}`, change.url];
      if (problem) lines.push(`Not ready to merge: ${problem.why}.`);
      if (problem?.approval) lines.push(`Approve it with \`/pstack:approve ${change.number}\`.`);
      if (isVerifying) lines.push(`Verifier: session ${verifying.sessionID}, since ${verifying.at}`);
      if (verdict) lines.push(...describeVerdict(verdict));
      if (await isGranted(change, "skip")) lines.push("The user let this content through without a verdict.");
      if (await isGranted(change, "approval")) lines.push("The user approved this content.");
      return lines.join("\n");
    },

    /** What the user would approve. Nothing is approved until `approve` runs on the result. */
    async approval(sessionID: string, selector: string): Promise<{ text: string; change?: Change; cwd: string }> {
      const cwd = await directoryOf(sessionID);
      const change = await findChange(cwd, selector.replace(/^#/, ""));
      const { gate } = await settingsAt(cwd, change.base);
      const name = `PR ${change.number}, ${change.title}`;
      if (change.state !== "OPEN") return { cwd, text: `${name} is ${change.state.toLowerCase()}, so there is nothing to approve.` };
      const sensitive = await sensitiveIn(change, gate);
      if (!sensitive.length) return { cwd, text: `${name} is not sensitive, so it needs no approval.` };
      if (await isGranted(change, "approval")) return { cwd, text: `You already approved ${name}, as it is now.` };
      const verdict = currentVerdict(await verdictsOn(change), change);
      const lines = [name, change.url, "Sensitive:", ...sensitive.map((item) => `- ${item}`), ...(verdict ? describeVerdict(verdict) : ["No verifier has checked this content. It cannot merge before that, also when you approve it."])];
      return { cwd, change, text: lines.join("\n") };
    },

    /** Only a user command calls this, with the content that the user saw. */
    async approve(cwd: string, change: Change, reason: string): Promise<string> {
      const at = new Date().toISOString();
      await ctx.storage.set(`${keyOf(change)}:approval:${at}`, { patch: change.patch, reason, at } satisfies Grant);
      await note(cwd, `The user approved ${change.url}${reason ? `: ${reason}` : ""}`);
      return `You approved PR ${change.number} as it is now. When its code changes, it needs a new approval.`;
    },

    /** Everything that waits for the user, and what happened since the last look. */
    async review(sessionID: string): Promise<string> {
      const cwd = await directoryOf(sessionID);
      const repository = await repositoryOf(cwd);
      const seenKey = `gate:reviewed:${repository}`;
      const now = new Date().toISOString();
      const since = ((await ctx.storage.get(seenKey)) as string | undefined) ?? new Date(Date.now() - 24 * HOUR).toISOString();
      const open = await listPullRequests(cwd, "open", ["number", "url", "title"]);
      const merged = (await listPullRequests(cwd, "merged", ["number", "url", "title", "mergedAt"])).filter(({ mergedAt }) => mergedAt && mergedAt > since);
      const states = await Promise.all(open.map(async ({ number, url, title }) => {
        const name = `PR ${number}, ${title}: ${url}`;
        try {
          // One without a verdict or a grant needs no download.
          if (!(await stored(`${keyOf({ repo: repoOf(url), number })}:`)).length) return { group: "stuck", line: `${name}\n  no verifier has checked it` };
          const change = await findChange(cwd, url);
          const problem = await changeProblem(cwd, change, (await settingsAt(cwd, change.base)).gate);
          const verdict = currentVerdict(await verdictsOn(change), change);
          const evidence = verdict ? [...verdict.evidence.map(({ path }) => `evidence: ${path}`), ...notesOf(verdict)].map((text) => `\n  ${text}`).join("") : "";
          if (!problem) return { group: "ready", line: name + evidence };
          return { group: problem.approval ? "approval" : "stuck", line: `${name}\n  ${problem.why}${evidence}` };
        } catch (error) {
          return { group: "stuck", line: `${name}\n  pstack cannot check it: ${message(error)}` };
        }
      }));
      const events = (await stored<Event>(`gate:log:${repository}:`)).filter(({ at }) => at > since);
      const latest = new Map(events.map(({ at, what }) => [what, at]));
      const section = (title: string, lines: string[]) => [`${title}: ${lines.length || "none"}`, ...lines.map((line) => `- ${line}`)];
      const of = (group: string) => states.filter((state) => state.group === group).map(({ line }) => line);
      await ctx.storage.set(seenKey, now);
      return [
        ...section("Waiting for your approval, with /pstack:approve <PR>", of("approval")),
        ...section("Verified, waiting for you to merge", of("ready")),
        ...section("Not ready", of("stuck")),
        ...section(`Merged since ${since}`, merged.map(({ number, title, url }) => `PR ${number}, ${title}: ${url}`)),
        ...section(`Stopped or let through since ${since}`, [...latest].map(([what, at]) => `${at}: ${what}`)),
      ].join("\n");
    },

    /** Lets one pull request, or one push to the default branch, through. Only a user command calls this. */
    async skip(sessionID: string, what: string, reason: string): Promise<string> {
      const cwd = await directoryOf(sessionID);
      const at = new Date().toISOString();
      if (what === "push") {
        await ctx.storage.set(await pushKey(cwd), { patch: "", reason, at });
        await note(cwd, `The user let one push to the default branch through: ${reason}`);
        return "pstack lets the next push to the default branch of this repository through, for one hour.";
      }
      const change = await findChange(cwd, what.replace(/^#/, ""));
      await ctx.storage.set(`${keyOf(change)}:skip:${at}`, { patch: change.patch, reason, at });
      await note(cwd, `The user let ${change.url} through without a verdict: ${reason}`);
      const { gate } = await settingsAt(cwd, change.base);
      const rest = (await changeProblem(cwd, change, gate))?.approval ? ` It is sensitive, so it also needs \`/pstack:approve ${change.number}\`.` : "";
      return `pstack lets PR ${change.number} merge without a verdict, as long as its code stays as it is now.${rest}`;
    },

    repositoryOf,
    /** How far one pull request or branch is, for noodle mode. */
    async progress(cwd: string, selector: string) {
      const change = await findChange(cwd, selector);
      const verdict = currentVerdict(await verdictsOn(change), change);
      const problem = await changeProblem(cwd, change, (await settingsAt(cwd, change.base)).gate);
      return { change, problem, result: verdict && (isPass(verdict) ? ("pass" as const) : ("fail" as const)), report: verdict?.report ?? "" };
    },

    /** The settings on the default branch. */
    settings: async (directory: string) => localSettings(directory),
    /** The settings in the working copy. Fast, and good enough to decide what to show. */
    settingsNow(directory: string): Settings {
      const file = resolve(directory, PROJECT_FILE);
      return readSettings([userLayer(), { name: file, text: existsSync(file) ? readFileSync(file, "utf8") : undefined }]);
    },

    /** What a verifier needs to know from the settings. */
    async checks(sessionID: string) {
      return (await localSettings(await directoryOf(sessionID))).gate;
    },
  };
}
