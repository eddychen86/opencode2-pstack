import { afterAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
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

test("accepts the root of a worktree or checkout, and nothing else", () => {
  const [linked, main, plain] = ["linked", "main", "plain"].map((name) => join(root, name));
  for (const dir of [linked, join(main, ".git"), plain]) mkdirSync(dir, { recursive: true });
  writeFileSync(join(linked, ".git"), "gitdir: elsewhere");
  expect([linked, main].map(worktreeProblem)).toEqual([undefined, undefined]);
  expect(worktreeProblem(plain)).toContain("not the root of a Git worktree");
  expect(worktreeProblem(join(root, "missing"))).toContain("not a folder");
  expect(worktreeProblem("linked")).toContain("not an absolute path");
});
