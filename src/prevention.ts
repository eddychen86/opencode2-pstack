// After a bug fix passes: finds the same mistake elsewhere, and has a worker make it impossible once it has happened twice.
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { Plugin } from "@opencode/plugin";
import { GUARD_PREFIX, isBugFix } from "./boundaries.ts";
import { fromRef } from "./fallback.ts";
import { type Change, defaultBranch, pullRequestFrom, run } from "./github.ts";
import { projectOf } from "./log.ts";
import { addEntries, type Entry, type Mistake, needsGuard, readMistakes, type Report } from "./mistakes.ts";
import type { Settings } from "./settings.ts";

type Context = Parameters<Parameters<typeof Plugin.define>[0]["setup"]>[0];
/** What a scout looks at. `rootID` is the session that hears about it. */
type Assignment = { commit: string; source: string; rootID: string };
/** The one guard that a project works on. */
type Active = { mistake: string; branch: string; at: string };

const HOUR = 3_600_000;
const WEEK = 7 * 24 * HOUR;

type Options = {
  data: string;
  scout: string;
  worker: string;
  /** The absolute path of the file that every worker reads first. */
  workerRules: string;
  correct: string;
  settings: (directory: string) => Promise<Settings>;
  rootOf: (sessionID: string) => Promise<{ id: string; location: { directory: string } }>;
  /** The model for a role, or undefined for the default. */
  modelOf: (sessionID: string, role: string) => Promise<string | undefined>;
  tell: (sessionID: string, text: string) => Promise<unknown>;
};

export function createPrevention(ctx: Context, { data, scout, worker, workerRules, correct, settings, rootOf, modelOf, tell }: Options) {
  const recordOf = async (cwd: string) => join(data, "opencode2-pstack", await projectOf(cwd), "mistakes.tsv");
  const activeKey = async (cwd: string) => `prevent:${await projectOf(cwd)}:active`;
  const assignmentKey = (sessionID: string) => `prevent:scout:${sessionID}`;

  /** Starts a session of its own, next to the subagents of `parentID`. */
  async function start({ parentID, agent, role, title, directory, text, before }: { parentID?: string; agent: string; role: string; title: string; directory: string; text: string; before?: (sessionID: string) => Promise<unknown> }) {
    const model = parentID ? await modelOf(parentID, role) : undefined;
    const { id } = await ctx.session.create({ ...(parentID ? { parentID } : {}), agent, title, location: { directory }, ...(model ? { model: fromRef(model) } : {}) });
    await before?.(id);
    await ctx.session.prompt({ sessionID: id, text });
    return id;
  }

  const known = (mistakes: Map<string, Mistake>) =>
    mistakes.size ? [...mistakes.values()].map(({ name, wrong, right }) => `- \`${name}\`: \`${wrong}\` instead of \`${right}\``).join("\n") : "- none yet";

  async function search(change: Change, rootID: string, directory: string) {
    const text = [
      `PR ${change.number}, ${change.title}, fixed a bug and passed its verification: ${change.url}`,
      `Read it with \`gh pr view ${change.number}\` and \`gh pr diff ${change.number}\`. Search at the commit \`${change.headRefOid}\`.`,
      "",
      "Known mistakes in this project:",
      known(readMistakes(await recordOf(directory))),
    ].join("\n");
    const assignment: Assignment = { commit: change.headRefOid, source: change.url, rootID };
    const id = await start({ parentID: rootID, agent: scout, role: "swarm workers", title: `Same mistake as PR ${change.number}?`, directory, text, before: (sessionID) => ctx.storage.set(assignmentKey(sessionID), assignment) });
    await tell(rootID, `pstack looks for the same mistake as in PR ${change.number}, in the background (session ${id}).`);
  }

  /** Brings the record up to date with the guard's pull request. Returns true while the project still works on one. */
  async function isBusy(cwd: string): Promise<boolean> {
    const key = await activeKey(cwd);
    const active = (await ctx.storage.get(key)) as Active | undefined;
    if (!active) return false;
    const pr = await pullRequestFrom(cwd, active.branch);
    if (pr?.state === "OPEN") return true;
    if (!pr && Date.now() - Date.parse(active.at) < 6 * HOUR) return true;
    const event = !pr ? "guard-dropped" : pr.state === "MERGED" ? "guard-merged" : "guard-rejected";
    addEntries(await recordOf(cwd), [{ mistake: active.mistake, event, source: pr?.url ?? active.branch }]);
    await ctx.storage.remove(key);
    return false;
  }

  function guardBrief({ name, wrong, right, places, source }: Mistake, { path, branch, base }: { path: string; branch: string; base: string }) {
    return [
      `Read ${workerRules} before anything else.`,
      `Worktree: ${path}`,
      "Write only in that folder. Its branch is ready.",
      "",
      `Goal: make one repeated mistake impossible in this repository. Handle only this one, and leave every other problem alone.`,
      "",
      `The mistake, \`${name}\`: \`${wrong}\`. It should be \`${right}\`. It was fixed in ${source}, which your branch already has.`,
      `It is also in:\n${places.map(({ place, text }) => `- ${place}: \`${text}\``).join("\n") || "- no other place now, but it happened before"}`,
      "",
      `1. Read ${correct}, and pick the highest level that works: architecture, then types, then a lint, then a test, then a document. When the project has no linter, use types or a test. If you must add a linter, say so in the pull request.`,
      "2. Fix the places above, and delete old code that an agent would copy. With more than 20 places, do not fix them all: let the check fail only for new ones, and list the rest in the pull request.",
      "3. The error of a new check names the right way. A rule that nothing can enforce goes into `AGENTS.md`, marked as not enforced.",
      "4. Prove it: the check fails on the code before the fix, and passes on yours. Keep both outputs for the pull request's text.",
      `5. Commit, push \`${branch}\`, and open one pull request with \`--base ${base}\`. Its title starts with \`refactor:\`, \`test:\`, or \`chore:\`, not with \`fix:\`. Its text names the mistake, the places, the level you picked and why no higher one works, and the proof.`,
      "6. Then start `pstack:verifier` for it, in a worktree of its own. On a FAIL, correct your work and have it verified again.",
      "7. Do not merge it. The user decides. Reply with its address and the verdict.",
    ].join("\n");
  }

  /** Starts the next guard, one at a time for each project. */
  async function advance(rootID: string) {
    const { location: { directory: cwd } } = await rootOf(rootID);
    if ((await settings(cwd)).prevention.afterBugFix !== "pr" || (await isBusy(cwd))) return;
    const file = await recordOf(cwd);
    const mistake = [...readMistakes(file).values()].find(needsGuard);
    if (!mistake) return;
    const stamp = new Date().toISOString().replace(/\D/g, "").slice(0, 12);
    const branch = `${GUARD_PREFIX}${mistake.name}-${stamp}`;
    await ctx.storage.set(await activeKey(cwd), { mistake: mistake.name, branch, at: new Date().toISOString() } satisfies Active);
    try {
      // On top of the fix while it is open, because the check would fail without it.
      const fix = /\/pull\/\d+$/.test(mistake.source) ? (JSON.parse(await run("gh", ["pr", "view", mistake.source, "--json", "state,headRefName,isCrossRepository"], cwd)) as Pick<Change, "state" | "headRefName" | "isCrossRepository">) : undefined;
      const base = fix?.state === "OPEN" && !fix.isCrossRepository ? fix.headRefName : ((await defaultBranch(cwd)) ?? "main");
      await run("git", ["fetch", "--quiet", "origin", `+refs/heads/${base}:refs/remotes/origin/${base}`], cwd);
      const path = join(data, "opencode2-pstack", await projectOf(cwd), "worktrees", `${mistake.name}-${stamp}`);
      await run("git", ["worktree", "add", "--quiet", "--no-track", "-b", branch, path, `refs/remotes/origin/${base}`], cwd);
      const id = await start({ parentID: rootID, agent: worker, role: "bug-fix", title: `Guard against ${mistake.name}`, directory: cwd, text: guardBrief(mistake, { path, branch, base }) });
      addEntries(file, [{ mistake: mistake.name, event: "guard-started", source: branch }]);
      await tell(rootID, `pstack saw the mistake "${mistake.name}" ${mistake.count} times, so a worker prepares a separate pull request that guards against it (session ${id}). You decide whether to merge it.`);
    } catch (error) {
      await ctx.storage.remove(await activeKey(cwd));
      throw error;
    }
  }

  /** Runs in the background, so that no verdict waits for it. */
  const later = (sessionID: string, work: () => Promise<unknown>) =>
    void work().catch((error) => tell(sessionID, `pstack could not go on with its search for repeated mistakes: ${error instanceof Error ? error.message : error}`).catch(() => {}));

  const isMain = async (cwd: string) => {
    const [own, shared] = (await run("git", ["rev-parse", "--path-format=absolute", "--git-dir", "--git-common-dir"], cwd)).trim().split("\n");
    return own === shared;
  };

  /** Looks at the last week of commits, when the user turned that on and there is something new. */
  async function scan(directory: string) {
    if (!(await isMain(directory).catch(() => false)) || !(await settings(directory)).prevention.weeklyScan) return;
    const key = `prevent:${await projectOf(directory)}:scan`;
    const last = (await ctx.storage.get(key)) as { at: string; commit: string } | undefined;
    if (last && Date.now() - Date.parse(last.at) < WEEK) return;
    const branch = await defaultBranch(directory);
    if (!branch) return;
    await run("git", ["fetch", "--quiet", "origin", branch], directory);
    const commit = (await run("git", ["rev-parse", `refs/remotes/origin/${branch}`], directory)).trim();
    const at = new Date().toISOString();
    await ctx.storage.set(key, { at, commit });
    if (last?.commit === commit) return;
    const range = last ? `${last.commit}..${commit}` : `${commit} --since=7.days`;
    if (!(await run("git", ["log", "--format=%h", ...range.split(" ")], directory)).trim()) return;
    const text = [
      "This is the weekly look at the project, not at one bug fix. Find mistakes that were made more than once.",
      `Read the commits with \`git log ${range}\`, reverts and fixes first, and the review comments of the pull requests they came from. Search at the commit \`${commit}\`. Record at most the three most frequent kinds.`,
      "",
      "Known mistakes in this project:",
      known(readMistakes(await recordOf(directory))),
    ].join("\n");
    await start({ agent: scout, role: "swarm workers", title: "pstack weekly look for repeated mistakes", directory, text, before: (sessionID) => ctx.storage.set(assignmentKey(sessionID), { commit, source: `weekly look ${at.slice(0, 10)}`, rootID: sessionID } satisfies Assignment) });
  }

  return {
    /** After a verdict that passes. */
    passed(change: Change, { prevention }: Settings, sessionID: string) {
      later(sessionID, async () => {
        const root = await rootOf(sessionID);
        if (change.headRefName.startsWith(GUARD_PREFIX)) {
          await tell(root.id, `pstack: the guard in PR ${change.number} passed its verification and waits for you: ${change.url}`);
          return;
        }
        if (prevention.afterBugFix === "off" || !isBugFix(change.title)) return;
        const key = `prevent:${change.repo}#${change.number}`;
        if (await ctx.storage.get(key)) return;
        await ctx.storage.set(key, true);
        await search(change, root.id, root.location.directory);
      });
    },

    /** Writes a report into the record. A scout's report can start a guard, and any other is only noted. */
    async record({ name, wrong, right, places }: Report, sessionID: string): Promise<string> {
      const assignment = (await ctx.storage.get(assignmentKey(sessionID))) as Assignment | undefined;
      const cwd = (await ctx.session.get({ sessionID })).location.directory;
      const commit = assignment?.commit ?? "HEAD";
      const source = assignment?.source ?? `session ${sessionID}`;
      const entries: Entry[] = [{ mistake: name, event: "bug", source, wrong, right }];
      for (const { file, line } of places) {
        const text = (await run("git", ["show", `${commit}:${file}`], cwd).catch(() => undefined))?.split("\n")[line - 1]?.trim();
        if (!text) throw new Error(`pstack recorded nothing: \`${file}\` has no text on line ${line} at \`${commit}\`. Correct the places, then call again.`);
        entries.push({ mistake: name, event: "place", source, place: `${file}:${line}`, text, wrong, right });
      }
      const file = await recordOf(cwd);
      addEntries(file, entries);
      const { count, guard } = readMistakes(file).get(name)!;
      if (assignment) later(assignment.rootID, () => advance(assignment.rootID));
      return `Recorded in ${file}. This project now has \`${name}\` ${count} times${guard === "guard-rejected" ? ", and the user turned a guard against it down" : ""}.`;
    },

    /** Starts what waited for the last guard. */
    advance: (sessionID: string) => later(sessionID, async () => advance((await rootOf(sessionID)).id)),

    /** Checks each hour whether the weekly look is due. Returns what stops it. */
    watch(directory: string) {
      if (!existsSync(directory)) return () => {};
      const look = () => void scan(directory).catch((error) => console.error("pstack weekly look:", error));
      const first = setTimeout(look, 5_000);
      const each = setInterval(look, HOUR);
      return () => {
        clearTimeout(first);
        clearInterval(each);
      };
    },
  };
}
