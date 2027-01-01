// Asks Git and the GitHub CLI about pull requests.
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";

export type PullRequest = {
  /** The name of the branch, in a project without GitHub. */
  number: number | string;
  url: string;
  title: string;
  state: "OPEN" | "CLOSED" | "MERGED";
  headRefOid: string;
  headRefName: string;
  /** From another repository. */
  isCrossRepository: boolean;
  baseRefName: string;
  statusCheckRollup: { /** Of a check run. */ name?: string; /** Of a commit status. */ context?: string; status?: string; conclusion?: string; state?: string }[];
};
/** A pull request with what its merge would bring in. */
export type Change = PullRequest & { /** `host/owner/repo`, without github.com. */ repo: string; base: string; files: string[]; /** Identifies the content of the change, apart from where it sits. */ patch: string };

export function run(program: string, args: string[], cwd: string, input?: string): Promise<string> {
  return new Promise((done, fail) => {
    const env = { ...process.env, GIT_TERMINAL_PROMPT: "0", GH_PROMPT_DISABLED: "1", GH_FORCE_TTY: "", NO_COLOR: "1" };
    const child = execFile(program, args, { cwd, env, timeout: 60_000, maxBuffer: 2 ** 29 }, (error, stdout, stderr) => {
      if (!error) return done(stdout);
      const why = stderr.trim().split("\n").at(-1) || error.message;
      fail(new Error((error as NodeJS.ErrnoException).code === "ENOENT" ? `\`${program}\` is not installed, or \`${cwd}\` is gone` : `\`${program} ${args[0]} ${args[1] ?? ""}\` failed: ${why}`.replace(" `", "`")));
    });
    child.stdin?.end(input);
  });
}

const FIELDS = "number,url,title,state,headRefOid,headRefName,isCrossRepository,baseRefName,statusCheckRollup";

export async function findPullRequest(cwd: string, selector?: string, repo?: string): Promise<PullRequest> {
  const args = ["pr", "view", ...(selector ? [selector] : []), ...(repo ? ["--repo", repo] : []), "--json", FIELDS];
  return JSON.parse(await run("gh", args, cwd)) as PullRequest;
}

export function repoOf(url: string): string {
  const [, host, repo] = url.match(/^https?:\/\/([^/]+)\/(.+)\/pull\/\d+/) ?? [];
  if (!repo) throw new Error(`\`${url}\` is not the address of a pull request`);
  return host === "github.com" ? repo : `${host}/${repo}`;
}

/** Hashes a diff without its line numbers and blob IDs, so that a rebase that changes nothing gives the same value. Unlike `git patch-id`, it counts whitespace. */
export function patchOf(diff: string): string {
  const content = diff.replace(/^@@ [^@]* @@.*$/gm, "@@").replace(/^index [0-9a-f]+\.\.[0-9a-f]+/gm, "index");
  return createHash("sha256").update(content).digest("hex");
}

/** The remote that holds this repository, or its address. */
async function remoteOf(cwd: string, { url }: PullRequest): Promise<string> {
  const repo = repoOf(url).split("/").slice(-2).join("/").toLowerCase();
  const remotes = (await run("git", ["remote", "-v"], cwd)).split("\n").map((line) => line.split(/\s+/));
  const found = remotes.find(([, address = ""]) => address.toLowerCase().replace(/\/$/, "").replace(/\.git$/, "").replace(":", "/").endsWith(`/${repo}`));
  return found?.[0] ?? url.replace(/\/pull\/\d+.*$/, ".git");
}

export async function readChange(cwd: string, pr: PullRequest): Promise<Change> {
  const remote = await remoteOf(cwd, pr);
  const base = (await run("git", ["ls-remote", remote, `refs/heads/${pr.baseRefName}`], cwd)).split(/\s/)[0];
  if (!base) throw new Error(`the target branch \`${pr.baseRefName}\` is not on \`${remote}\``);
  await run("git", ["fetch", "--quiet", "--no-tags", "--no-write-fetch-head", remote, `refs/pull/${pr.number}/head`, `refs/heads/${pr.baseRefName}`], cwd);
  return withDiff(cwd, pr, base, repoOf(pr.url));
}

/** Starts the name of a branch that stands in for a pull request, where the project has no GitHub. */
export const BRANCH = "branch:";
/** `PR 12`, or the branch. */
export const nameOf = ({ number }: Pick<PullRequest, "number">) => (typeof number === "number" ? `PR ${number}` : `branch \`${number.slice(BRANCH.length)}\``);

/** A local branch, in the shape of a pull request into the branch of the main checkout. */
export async function readBranch(cwd: string, name: string, repo: string): Promise<Change> {
  const git = (...args: string[]) => run("git", args, cwd).then((text) => text.trim());
  const headRefOid = await git("rev-parse", "--verify", `refs/heads/${name}`);
  const baseRefName = (await git("worktree", "list", "--porcelain")).match(/^branch refs\/heads\/(.+)$/m)?.[1] ?? "main";
  const base = await git("rev-parse", "--verify", `refs/heads/${baseRefName}`);
  const from = await git("merge-base", base, headRefOid);
  const title = await git("log", "-1", "--format=%s", headRefOid);
  const pr: PullRequest = { number: `${BRANCH}${name}`, url: `${BRANCH}${name}`, title, state: from === headRefOid ? "MERGED" : "OPEN", headRefOid, headRefName: name, isCrossRepository: false, baseRefName, statusCheckRollup: [] };
  return withDiff(cwd, pr, base, repo);
}

async function withDiff(cwd: string, pr: PullRequest, base: string, repo: string): Promise<Change> {
  const from = (await run("git", ["merge-base", base, pr.headRefOid], cwd)).trim();
  const diff = await run("git", ["diff-tree", "-r", "-p", "--binary", "--no-renames", from, pr.headRefOid], cwd);
  const names = await run("git", ["diff-tree", "-r", "-z", "--name-only", "--no-renames", from, pr.headRefOid], cwd);
  return { ...pr, repo, base, files: names.split("\0").filter(Boolean), patch: patchOf(diff) };
}

/** A file of a commit, or undefined when the commit does not have it. */
export const readFileAt = (cwd: string, commit: string, path: string) =>
  run("git", ["cat-file", "-e", `${commit}^{commit}`], cwd).then(() => run("git", ["show", `${commit}:${path}`], cwd).catch(() => undefined));

/** Why the checks of this head do not count as passed, or undefined when they do. A repository without checks passes. */
export function checksProblem({ statusCheckRollup }: Pick<PullRequest, "statusCheckRollup">): string | undefined {
  const results = (statusCheckRollup ?? []).map(({ status, conclusion, state }) => (state ?? (status && status !== "COMPLETED" ? status : conclusion) ?? "").toUpperCase());
  const isPassed = (result: string) => ["SUCCESS", "NEUTRAL", "SKIPPED"].includes(result);
  const failed = results.filter((result) => ["FAILURE", "ERROR", "CANCELLED", "TIMED_OUT", "ACTION_REQUIRED", "STARTUP_FAILURE", "STALE"].includes(result));
  if (failed.length) return `${failed.length} of its checks failed`;
  return results.every(isPassed) ? undefined : "its checks are still running";
}

/** The checks that GitHub requires, or all of them when it requires none. An optional check that fails does not stop a merge. */
export async function neededChecks(cwd: string, { url, statusCheckRollup }: PullRequest): Promise<PullRequest["statusCheckRollup"]> {
  const text = await run("gh", ["pr", "checks", url, "--required", "--json", "name"], cwd).catch(() => "[]");
  const required = new Set((JSON.parse(text || "[]") as { name: string }[]).map(({ name }) => name));
  const needed = statusCheckRollup.filter(({ name, context }) => required.has(name ?? context ?? ""));
  return needed.length ? needed : statusCheckRollup;
}

export type Listed = { number: number; url: string; title: string; body: string; headRefName?: string; mergedAt?: string; mergeCommit?: { oid: string } | null; files?: { path: string }[] };
export async function listPullRequests(cwd: string, state: "open" | "merged", fields: (keyof Listed)[], { repo, since }: { repo?: string; /** Merged on this day or later. */ since?: Date } = {}): Promise<Listed[]> {
  return JSON.parse(await run("gh", ["pr", "list", "--state", state, "--limit", since ? "1000" : "50", ...(since ? ["--search", `merged:>=${since.toISOString().slice(0, 10)}`] : []), ...(repo ? ["--repo", repo] : []), "--json", fields.join(",")], cwd)) as Listed[];
}

/** The pull request from this branch of the repository, in any state. */
export async function pullRequestFrom(cwd: string, branch: string): Promise<{ url: string; state: PullRequest["state"] } | undefined> {
  const found = JSON.parse(await run("gh", ["pr", "list", "--state", "all", "--head", branch, "--limit", "1", "--json", "url,state"], cwd)) as { url: string; state: PullRequest["state"] }[];
  return found[0];
}

/** How often a run of the checks has started, the first time included. */
export async function attemptOf(cwd: string, { run: id, job, repo }: { run?: string; job?: string; repo?: string }): Promise<number> {
  const args = ["run", "view", ...(job ? ["--job", job] : [id!]), ...(repo ? ["--repo", repo] : []), "--json", "attempt"];
  return (JSON.parse(await run("gh", args, cwd)) as { attempt: number }).attempt;
}

/** What this branch adds to the default branch. */
export async function branchWork(cwd: string): Promise<{ subject: string; messages: string; files: string[] }> {
  const range = `refs/remotes/origin/${await defaultBranch(cwd)}`;
  const git = (...args: string[]) => run("git", args, cwd).catch(() => "");
  const messages = await git("log", "--reverse", "--format=%B", `${range}..HEAD`);
  return { subject: messages.split("\n")[0], messages, files: (await git("diff", "--name-only", "-z", `${range}...HEAD`)).split("\0").filter(Boolean) };
}

/** The branch that a push to `remote` must not change without a check, or undefined when the gate does not cover this push. */
export async function defaultBranch(cwd: string, remote = "origin"): Promise<string | undefined> {
  const git = (...args: string[]) => run("git", args, cwd).then((text) => text.trim(), () => "");
  const address = await git("remote", "get-url", remote);
  if (!/github/i.test(address || remote)) return;
  const head = (await git("symbolic-ref", "--short", `refs/remotes/${remote}/HEAD`)).slice(remote.length + 1);
  if (head) return head;
  for (const name of ["main", "master"]) if (await git("rev-parse", "--verify", "--quiet", `refs/remotes/${remote}/${name}`)) return name;
}
export const currentBranch = (cwd: string) => run("git", ["branch", "--show-current"], cwd).then((text) => text.trim(), () => "");
