import { afterAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { $ } from "bun";
import { worktreeOf, worktreeProblem } from "../../src/worktree.ts";

const root = mkdtempSync(join(tmpdir(), "opencode2-pstack-worktree-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

test("finds the worktree line under the line that OpenCode adds", () => {
  expect(worktreeOf("You are a subagent spawned by another session.\nDo it.\nWorktree: /a/my tree \nMore.")).toBe("/a/my tree");
  expect(worktreeOf("Worktree: `/a/b`")).toBe("/a/b");
});

test("takes only a line of its own", () => {
  expect(worktreeOf("Use a Worktree: /a/b")).toBeUndefined();
  expect(worktreeOf("Worktree:\n/a/b")).toBeUndefined();
});

test("accepts the root of a linked worktree, and nothing else", async () => {
  const [linked, relative, pruned, main, plain] = ["linked", "relative", "pruned", "main", "plain"].map((name) => join(root, name));
  for (const dir of [main, plain]) mkdirSync(dir);
  const git = (...args: string[]) => $`git -c user.name=t -c user.email=t@t -c protocol.file.allow=always ${args}`.cwd(main).quiet();
  await git("init");
  await git("commit", "--allow-empty", "-m", "first");
  for (const path of [linked, relative, pruned]) await git("worktree", "add", path);
  await Bun.write(join(relative, ".git"), "gitdir: ../main/.git/worktrees/relative\n");
  rmSync(join(main, ".git/worktrees/pruned"), { recursive: true });
  await git("submodule", "add", main, "sub");

  expect([linked, relative].map(worktreeProblem)).toEqual([undefined, undefined]);
  expect(worktreeProblem(main)).toContain("a main checkout");
  expect(worktreeProblem(join(main, "sub"))).toContain("not a linked Git worktree");
  expect(worktreeProblem(pruned)).toContain("not a linked Git worktree");
  expect(worktreeProblem(plain)).toContain("not the root of a Git worktree");
  expect(worktreeProblem(join(root, "missing"))).toContain("not a folder");
  expect(worktreeProblem(`${linked}. ${"Work only in this worktree. ".repeat(20)}`)).toContain("not a folder");
  expect(worktreeProblem("linked")).toContain("not an absolute path");
});
