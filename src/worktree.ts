// Reads the worktree that a subagent's brief names, and checks that a subagent can work there.
import { existsSync, statSync } from "node:fs";
import { isAbsolute, join } from "node:path";

/** The path on the brief's `Worktree: <path>` line. OpenCode puts its own line above the brief. */
export function worktreeOf(brief: string): string | undefined {
  return brief.match(/^Worktree:[ \t]*(\S.*?)[ \t]*$/m)?.[1].replace(/^`(.*)`$/, "$1");
}

/** Why a subagent cannot start in this folder, or undefined when it can. */
export function worktreeProblem(path: string): string | undefined {
  if (!isAbsolute(path)) return `\`${path}\` is not an absolute path`;
  if (!statSync(path, { throwIfNoEntry: false })?.isDirectory()) return `\`${path}\` is not a folder`;
  // A linked worktree has a `.git` file, and a main checkout has a `.git` folder.
  if (!existsSync(join(path, ".git"))) return `\`${path}\` is not the root of a Git worktree`;
}
