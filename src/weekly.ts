// The timer of what happens once a week while OpenCode has a project open.
import { existsSync } from "node:fs";
import { run } from "./github.ts";

export const HOUR = 3_600_000;
export const WEEK = 7 * 24 * HOUR;

/** Only the main checkout, so that the worktrees of a project do not each do the same. */
const isMain = async (cwd: string) => {
  const [own, shared] = (await run("git", ["rev-parse", "--path-format=absolute", "--git-dir", "--git-common-dir"], cwd)).trim().split("\n");
  return own === shared;
};

/** Looks now and then each hour whether something is due. Returns what stops it. */
export function eachHour(directory: string, name: string, look: (directory: string) => Promise<unknown>) {
  if (!existsSync(directory)) return () => {};
  const check = () => void isMain(directory).catch(() => false).then((is) => (is ? look(directory) : undefined)).catch((error) => console.error(`pstack ${name}:`, error));
  const first = setTimeout(check, 5_000);
  const each = setInterval(check, HOUR);
  return () => {
    clearTimeout(first);
    clearInterval(each);
  };
}
