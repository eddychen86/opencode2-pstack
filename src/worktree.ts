// Reads the worktree that a subagent's brief names, and checks that a subagent can work there.
import { existsSync, readFileSync, statSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";

/** The path on the brief's `Worktree: <path>` line. OpenCode puts its own line above the brief. */
export function worktreeOf(brief: string): string | undefined {
  return brief.match(/^Worktree:[ \t]*(\S.*?)[ \t]*$/m)?.[1].replace(/^`(.*)`$/, "$1");
}

/** Why a subagent cannot start in this folder, or undefined when it can. */
export function worktreeProblem(path: string): string | undefined {
  if (!isAbsolute(path)) return `\`${path}\` is not an absolute path`;
  // `statSync` throws on a line that is too long to be a path. `existsSync` does not.
  if (!existsSync(path) || !statSync(path).isDirectory()) return `\`${path}\` is not a folder`;
  const git = statSync(join(path, ".git"), { throwIfNoEntry: false });
  if (!git) return `\`${path}\` is not the root of a Git worktree`;
  if (git.isDirectory()) return `\`${path}\` is a main checkout, not a worktree of its own`;
  // A submodule has a `.git` file too. Only a linked worktree's Git folder has `commondir`, and it is gone once the worktree is pruned.
  const gitDir = readFileSync(join(path, ".git"), "utf8").match(/^gitdir: (.+)$/m)?.[1];
  if (!gitDir || !existsSync(join(resolve(path, gitDir), "commondir"))) return `\`${path}\` is not a linked Git worktree`;
}
