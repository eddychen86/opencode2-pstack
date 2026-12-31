import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { addEntries, type Entry, needsGuard, readMistakes } from "../../src/mistakes.ts";

/** The state after each step. */
function after(...steps: Omit<Entry, "mistake">[][]) {
  const folder = mkdtempSync(join(tmpdir(), "opencode2-pstack-mistakes-"));
  const file = join(folder, "mistakes.tsv");
  const states = steps.map((entries) => {
    addEntries(file, entries.map((entry) => ({ mistake: "strict-limit", wrong: "a > b", right: "a >= b", ...entry })));
    const mistake = readMistakes(file).get("strict-limit")!;
    return { count: mistake.count, guard: needsGuard(mistake) };
  });
  rmSync(folder, { recursive: true });
  return states;
}
const bug = (source: string) => ({ event: "bug", source }) as const;
const place = (at: string, text: string) => ({ event: "place", source: "PR", place: at, text }) as const;

test("one bug is only noted, and the second sighting asks for a guard", () => {
  expect(after([bug("PR 1")], [bug("PR 2")])).toEqual([{ count: 1, guard: false }, { count: 2, guard: true }]);
  expect(after([bug("PR 1"), place("a.ts:3", "x > 1"), place("b.ts:4", "y > 1")])).toEqual([{ count: 3, guard: true }]);
});

test("the same bug or line does not count twice", () => {
  expect(after([bug("PR 1")], [bug("PR 1")]).at(-1)).toEqual({ count: 1, guard: false });
  // The line moved, because something above it changed.
  expect(after([place("a.ts:3", "x > 1")], [place("a.ts:9", "x > 1")]).at(-1)!.count).toBe(1);
});

test("a guard is not proposed while one is open, or after the user turned it down", () => {
  const twice = [bug("PR 1"), bug("PR 2")];
  const guard = (event: "started" | "rejected" | "merged" | "dropped") => [{ event: `guard-${event}`, source: "prevent/x" } as const];
  expect(after(twice, guard("started")).at(-1)!.guard).toBe(false);
  expect(after(twice, guard("started"), guard("rejected"), [bug("PR 3")]).at(-1)!.guard).toBe(false);
  expect(after(twice, guard("started"), guard("dropped")).at(-1)!.guard).toBe(true);
  expect(after(twice, guard("started"), guard("merged"), [bug("PR 3")], [bug("PR 4")]).slice(-2)).toEqual([{ count: 1, guard: false }, { count: 2, guard: true }]);
});
