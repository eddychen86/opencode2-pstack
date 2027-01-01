import { expect, test } from "bun:test";
import { durationText, type Merged, weeklyReport } from "../../src/report.ts";

const now = Date.parse("2027-01-29T12:00:00Z");
const daysAgo = (days: number) => new Date(now - days * 86_400_000).toISOString();
const pr = (number: number, days: number, more: Partial<Merged> = {}): Merged => ({ number, url: `https://github.com/o/r/pull/${number}`, title: `feat: ${number}`, body: "", mergedAt: daysAgo(days), ...more });
const report = (values: Partial<Parameters<typeof weeklyReport>[0]>) => weeklyReport({ project: "o/r", now, merged: [], verdicts: new Map(), reverts: [], ...values });

test("counts merges, first verdicts, and the time to the merge", () => {
  const text = report({
    merged: [pr(1, 1), pr(2, 2), pr(3, 3), pr(4, 8)],
    verdicts: new Map([
      [1, [{ at: daysAgo(1.5), result: "FAIL" }, { at: daysAgo(1.25), result: "PASS" }]], // 6 h
      [2, [{ at: daysAgo(2.5), result: "PASS" }]], // 12 h
      [3, [{ at: daysAgo(3.5), result: "PASS" }, { at: daysAgo(3.25), result: "FAIL" }]], // The last one failed.
      [4, [{ at: daysAgo(9), result: "PASS" }]], // Before this week.
    ]),
  });
  expect(text).toContain("| Merged | 3 |");
  expect(text).toContain("| Merged after a verifier passed them | 2 of 3 (67%) |");
  expect(text).toContain("| Passed their first verification | 2 of 3 (67%) |");
  expect(text).toContain("median | 9 h |");
  expect(text).toContain("## Merged without a passing verdict\n\n- [#3]");
});

test("counts a revert only for the week whose 14 days are over", () => {
  const text = report({
    merged: [
      pr(1, 15),
      pr(2, 16, { mergeCommit: { oid: "abcdef1234" } }),
      pr(3, 17),
      pr(4, 20),
      pr(5, 3),
      pr(6, 14.5, { body: "Reverts o/r#1" }),
      pr(7, 2, { body: "Reverts o/r#3\nReverts x/y#4\nReverts #5" }),
    ],
    reverts: [{ at: daysAgo(10), sha: "abcdef1" }],
  });
  // 1, 2, 3, 4, and 6 were merged in that week. 3 was reverted after 15 days.
  expect(text).toContain("from 2027-01-08 to 2027-01-15 | 2 of 5 (40%) |");
  expect(text).toContain("## Reverted\n\n- [#1]");
  expect(text).toContain("- [#2]");
});

test("an empty week has nothing to count", () => {
  expect(report({})).not.toMatch(/NaN|Infinity/);
  expect([20 * 60_000, 5 * 3_600_000, 72 * 3_600_000].map(durationText)).toEqual(["20 min", "5 h", "3 days"]);
});
