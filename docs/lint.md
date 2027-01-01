# Lint violations must not increase

The user turned this on. Compare the project's own linter on the code before and after the change, and give the counts in `lint`.

1. Find the project's own lint command, in its scripts, its CI, or its instructions. Do not add a linter, and do not use a formatter or a type checker instead. When there is none, say so in `noLint` and stop here.
2. Run it on the head commit, without a flag that fixes files. Count errors and warnings together, over the whole project. Save the output.
3. When the head has violations, count the base too. Take the commit that the change started from, `git merge-base <head> origin/<target branch>`, in a folder of its own: `git worktree add --detach <folder outside the repository> <commit>`. Install there, run the same command with the same version, and remove the folder with `git worktree remove`.
4. Read the diff for comments that turn a rule off, such as `eslint-disable`, `biome-ignore`, `noqa`, or `nolint`. One without a reason next to it goes into `silenced`.
5. Read the diff for changes to the linter's settings and to the lint command. A rule that is removed or loosened, or files that are left out, go into `weakened`. A new or stricter rule does not. When a new rule finds old code, count the base with the new settings too, so that only new code counts.

More violations than before, or a silenced rule without a reason, is a `FAIL`. Name the new violations with their file and line. Old violations are not part of the change, so leave them out of the report.

When the linter does not run, find out why. A linter that the change broke is a `FAIL`. One that is also broken on the base goes into `noLint`.
