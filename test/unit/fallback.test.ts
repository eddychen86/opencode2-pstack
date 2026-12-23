import { expect, test } from "bun:test";
import { findChain, fromRef, isModelFailure, ownDelay, shouldMove, toRef } from "../../src/fallback.ts";
import { parseRoles } from "../../src/models.ts";

const available = ["a", "b", "c"].map((id) => ({ providerID: "x", id, variants: [{ id: "low" }, { id: "high" }] }));
const retry = (delay = 0) => ({ retry: true, delay }) as const;

test("converts between a session's model and a reference", () => {
  for (const ref of ["x/a", "x/a#high", "openrouter/vendor/model#low"]) expect(toRef(fromRef(ref))).toBe(ref);
  expect(toRef({ providerID: "x", id: "a", variant: "default" })).toBe("x/a");
});

test("picks the session's own chain, then the fallback line, then the same model at another effort", () => {
  const roles = "bug-fix: x/a#high -> x/b\nswarm workers: x/a#low -> x/c";
  const find = (model: string, text: string) => findChain(model, parseRoles(text), available);
  expect(find("x/a#low", roles)).toEqual(["x/a#low", "x/c"]);
  expect(find("x/a", roles)).toEqual(["x/a", "x/b"]);
  expect(find("x/a", `${roles}\nfallback: x/c -> x/b`)).toEqual(["x/a", "x/c", "x/b"]);
  expect(find("x/c", `${roles}\nfallback: x/c -> x/b`)).toEqual(["x/c", "x/b"]);
  expect(find("x/b", roles)).toEqual(["x/b"]);
});

test("moves at once when a retry cannot help, and after three requests when it can", () => {
  const route = { chain: ["x/a", "x/b"], since: 1 };
  expect(shouldMove(route, 2, { retry: false })).toBe(true);
  expect(shouldMove(route, 2, retry(600_000))).toBe(true);
  expect([2, 3, 4].map((attempt) => shouldMove(route, attempt, retry()))).toEqual([false, false, true]);
  expect(shouldMove({ chain: ["x/b"], since: 4 }, 5, { retry: false })).toBe(false);
});

test("reaches the last model of a long chain within 11 requests", () => {
  for (const length of [2, 4, 8, 11]) {
    let route = { chain: Array.from({ length }, (_, index) => `x/${index}`), since: 1 };
    for (let attempt = 2; attempt <= 11; attempt++) if (shouldMove(route, attempt, retry())) route = { chain: route.chain.slice(1), since: attempt };
    expect(route.chain).toEqual([`x/${length - 1}`]);
  }
});

test("counts the delay per model, and never undercuts Retry-After", () => {
  expect(ownDelay({ chain: [], since: 4 }, 5, 10_000)).toBe(2_000);
  expect(ownDelay({ chain: [], since: 4 }, 5, 10_000, 8_000)).toBe(8_000);
  expect(ownDelay({ chain: [], since: 1 }, 2, 1_500)).toBe(1_500);
});

test("does not treat a refusal or a tool error as a model failure", () => {
  expect(["provider.auth", "provider.rate-limit", "provider.transport"].every(isModelFailure)).toBe(true);
  expect(["provider.content-filter", "permission.rejected", "tool.execution", "unknown"].some(isModelFailure)).toBe(false);
});
