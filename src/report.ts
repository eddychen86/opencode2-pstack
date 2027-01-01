// Once a week, counts how the pull requests went. Only for the user: it goes into a file, because an agent that sees the numbers could work for them.
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Plugin } from "@opencode/plugin";
import { isPass, type Verdict } from "./evidence.ts";
import { defaultBranch, type Listed, listPullRequests, repoOf, run } from "./github.ts";
import { projectOf } from "./log.ts";
import type { Settings } from "./settings.ts";
import { HOUR, WEEK } from "./weekly.ts";

type Context = Parameters<Parameters<typeof Plugin.define>[0]["setup"]>[0];
export type Merged = Pick<Listed, "number" | "url" | "title" | "body" | "mergedAt" | "mergeCommit">;
/** The verdicts of each pull request, by its number. */
export type Verdicts = Map<number, Pick<Verdict, "at" | "result">[]>;
/** A commit on the default branch that says it reverts another one. */
export type Revert = { at: string; sha: string };

const REVERT_DAYS = 14;
const day = (time: number) => new Date(time).toISOString().slice(0, 10);
const share = (part: number, all: number) => (all ? `${part} of ${all} (${Math.round((100 * part) / all)}%)` : "none to count");

export function durationText(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.round(ms / HOUR);
  return hours < 48 ? `${hours} h` : `${Math.round(hours / 24)} days`;
}

/** The pull requests that another merged one says it reverts. GitHub's button writes `Reverts owner/repo#12`. */
const revertedBy = ({ body, url }: Merged) => {
  const own = repoOf(url).split("/").slice(-2).join("/").toLowerCase();
  return [...(body ?? "").matchAll(/^Reverts ([\w.-]+\/[\w.-]+)?#(\d+)/gim)].filter(([, repo]) => !repo || repo.toLowerCase() === own).map(([, , number]) => Number(number));
};

export function weeklyReport({ project, now, merged, verdicts, reverts }: { project: string; now: number; merged: Merged[]; verdicts: Verdicts; reverts: Revert[] }): string {
  const mergedIn = (from: number, to: number) => merged.filter(({ mergedAt }) => Date.parse(mergedAt ?? "") >= from && Date.parse(mergedAt ?? "") < to);
  const from = now - WEEK;
  const week = mergedIn(from, now);
  /** The last verdict before the merge, when it passed. */
  const passOf = ({ number, mergedAt }: Merged) => {
    const last = (verdicts.get(number) ?? []).filter(({ at }) => at <= new Date(mergedAt!).toISOString()).sort((a, b) => a.at.localeCompare(b.at)).at(-1);
    return last && isPass(last) ? last : undefined;
  };
  const waits = week.flatMap((pr) => { const pass = passOf(pr); return pass ? [Date.parse(pr.mergedAt!) - Date.parse(pass.at)] : []; }).sort((a, b) => a - b);
  const firsts = [...verdicts.values()].map((list) => list.reduce((a, b) => (b.at < a.at ? b : a))).filter(({ at }) => Date.parse(at) >= from && Date.parse(at) < now);

  // Only the week whose 14 days are over, because a later revert would change the number.
  const end = now - REVERT_DAYS * 24 * HOUR;
  const settled = mergedIn(end - WEEK, end);
  const reverted = settled.filter((pr) => {
    const isSoon = (at?: string) => { const after = Date.parse(at ?? "") - Date.parse(pr.mergedAt!); return after >= 0 && after <= REVERT_DAYS * 24 * HOUR; };
    return merged.some((other) => isSoon(other.mergedAt) && revertedBy(other).includes(pr.number)) || reverts.some(({ at, sha }) => isSoon(at) && !!pr.mergeCommit?.oid.startsWith(sha));
  });
  const line = ({ number, title, url }: Merged) => `- [#${number}](${url}) ${title.replace(/\s+/g, " ")}`;
  return [
    `# Pull requests of ${project}, ${day(from)} to ${day(now)}`,
    "",
    "| | |",
    "| --- | --- |",
    `| Merged | ${week.length} |`,
    `| Merged after a verifier passed them | ${share(waits.length, week.length)} |`,
    `| Passed their first verification | ${share(firsts.filter(isPass).length, firsts.length)} |`,
    `| From the last verdict to the merge, median | ${waits.length ? durationText((waits[(waits.length - 1) >> 1] + waits[waits.length >> 1]) / 2) : "none to count"} |`,
    `| Reverted within ${REVERT_DAYS} days, of those merged from ${day(end - WEEK)} to ${day(end)} | ${share(reverted.length, settled.length)} |`,
    "",
    "Verdicts count only when they were recorded on this computer. A revert counts when it names the pull request or its commit.",
    ...(reverted.length ? ["", "## Reverted", "", ...reverted.map(line)] : []),
    ...(week.length > waits.length ? ["", "## Merged without a passing verdict", "", ...week.filter((pr) => !passOf(pr)).map(line)] : []),
    "",
  ].join("\n");
}

export function createReport(ctx: Context, { data, settings }: { data: string; settings: (directory: string) => Promise<Settings> }) {
  const folderOf = async (cwd: string) => join(data, "opencode2-pstack", await projectOf(cwd), "reports");

  async function verdictsIn(repo: string): Promise<Verdicts> {
    const found: Verdicts = new Map();
    const prefix = `gate:${repo}#`;
    for (let after: string | undefined; ; ) {
      const { entries, next } = await ctx.storage.scan({ prefix, ...(after ? { after } : {}) });
      for (const { key, value } of entries) {
        const number = Number(key.slice(prefix.length).match(/^(\d+):verdict:/)?.[1]);
        if (number) found.set(number, [...(found.get(number) ?? []), value as Verdict]);
      }
      if (!next) return found;
      after = next;
    }
  }

  return {
    /** Writes the report when the user turned it on and the last one is a week old. */
    async writeWhenDue(cwd: string) {
      if (!(await settings(cwd)).report.weekly) return;
      const project = await projectOf(cwd);
      const key = `report:${project}`;
      const now = Date.now();
      const last = (await ctx.storage.get(key)) as string | undefined;
      if (last && now - Date.parse(last) < WEEK) return;
      const branch = await defaultBranch(cwd);
      if (!branch) return;
      const since = new Date(now - WEEK - REVERT_DAYS * 24 * HOUR);
      const merged = await listPullRequests(cwd, "merged", ["number", "url", "title", "body", "mergedAt", "mergeCommit"], { since });
      const { url } = JSON.parse(await run("gh", ["repo", "view", "--json", "url"], cwd)) as { url: string };
      await run("git", ["fetch", "--quiet", "origin", `+refs/heads/${branch}:refs/remotes/origin/${branch}`], cwd);
      const log = await run("git", ["log", `--since=${since.toISOString()}`, "--grep=This reverts commit", "--format=%cI%x1f%b%x1e", `refs/remotes/origin/${branch}`], cwd);
      const reverts = log.split("\x1e").flatMap((entry) => {
        const [at, body = ""] = entry.trim().split("\x1f");
        return [...body.matchAll(/This reverts commit ([0-9a-f]{7,40})/g)].map(([, sha]) => ({ at, sha }));
      });
      const folder = await folderOf(cwd);
      mkdirSync(folder, { recursive: true });
      writeFileSync(join(folder, `${day(now)}.md`), weeklyReport({ project, now, merged, verdicts: await verdictsIn(repoOf(`${url}/pull/0`)), reverts }));
      // Only now, so that a report that failed is tried again in an hour.
      await ctx.storage.set(key, new Date(now).toISOString());
    },

    /** The newest report, while the user has them on. */
    async latest(cwd: string): Promise<string | undefined> {
      if (!(await settings(cwd)).report.weekly) return;
      const folder = await folderOf(cwd);
      const name = existsSync(folder) ? readdirSync(folder).filter((file) => file.endsWith(".md")).sort().at(-1) : undefined;
      return name && join(folder, name);
    },
  };
}
