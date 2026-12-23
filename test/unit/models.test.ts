import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { findProblems, parseRoles, resolveChain, resolveRole } from "../../src/models.ts";

const model = (providerID: string, id: string, ...variants: string[]) => ({ providerID, id, variants: variants.map((v) => ({ id: v })) });
const available = [
  model("anthropic", "claude-opus-5-5", "high", "xhigh"),
  model("anthropic", "claude-fable-5-2", "high"),
  model("anthropic", "claude-fable-5-2-fast", "high"),
  model("openai", "gpt-6.2-sol", "medium"),
];

test("reads every default role from setup-pstack", () => {
  const roles = parseRoles(readFileSync(join(import.meta.dir, "../../vendor/pstack/skills/setup-pstack/SKILL.md"), "utf8"));
  expect([...roles.keys()]).toEqual([
    "feature, refactoring", "bug-fix", "perf-issue", "hillclimb", "judgment and prose",
    "arena runners", "arena cross-judge pool", "swarm workers", "interrogate reviewers",
  ]);
  expect(roles.get("arena runners")).toHaveLength(3);
});

test("reads a models file and skips its comments", () => {
  const roles = parseRoles("# pstack: models\n# defaults: 3\n# budget: small (medium)\nbug-fix: openai/gpt-6.2-sol#medium\narena runners: auto, auto\n");
  expect([...roles]).toEqual([["bug-fix", ["openai/gpt-6.2-sol#medium"]], ["arena runners", ["auto", "auto"]]]);
});

test("turns slugs into models this machine has", () => {
  const cases = {
    "claude-opus-5-5-xhigh-fast": "anthropic/claude-opus-5-5#xhigh",
    "claude-fable-5-2-high-fast": "anthropic/claude-fable-5-2-fast#high",
    "gpt-6-2-sol-medium": "openai/gpt-6.2-sol#medium",
    "openai/gpt-6.2-sol#medium": "openai/gpt-6.2-sol#medium",
    "openai/gpt-6.2-sol#max": "openai/gpt-6.2-sol",
    auto: "inherit-parent",
    "inherit-parent": "inherit-parent",
    "gemini-4-neon-xhigh": "inherit-parent (gemini-4-neon-xhigh is not available here)",
    "google/gemini-4-neon": "inherit-parent (google/gemini-4-neon is not available here)",
  };
  for (const [slug, expected] of Object.entries(cases)) expect(resolveRole(slug, available)).toBe(expected);
});

test("reads an arrow as backups for one seat", () => {
  const cases = {
    "openai/gpt-6.2-sol#medium -> anthropic/claude-opus-5-5#high": ["openai/gpt-6.2-sol#medium", "anthropic/claude-opus-5-5#high"],
    "openai/gpt-6.2-sol → anthropic/claude-opus-5-5": ["openai/gpt-6.2-sol", "anthropic/claude-opus-5-5"],
    "google/gemini-4-neon -> openai/gpt-6.2-sol": ["openai/gpt-6.2-sol"],
    "openai/gpt-6.2-sol -> openai/gpt-6.2-sol": ["openai/gpt-6.2-sol"],
    "google/a -> google/b": ["inherit-parent (google/a is not available here)"],
    "auto -> openai/gpt-6.2-sol": ["inherit-parent"],
  };
  for (const [entry, expected] of Object.entries(cases)) expect(resolveChain(entry, available)).toEqual(expected);
});

test("names what is wrong in a models file", () => {
  const find = (text: string) => findProblems(parseRoles(text), available);
  expect(find("bug-fix: openai/gpt-6.2-sol#medium -> anthropic/claude-opus-5-5#high\nswarm workers: auto\n")).toEqual([]);
  expect(find("bug-fix: openai/gpt-6.2-sol#meduim\n")).toEqual([expect.stringContaining("has no variant `meduim`")]);
  expect(find("bug-fix: openai/gpt-6.2-sol -> google/gemini-4-neon\n")).toEqual([expect.stringContaining("the chain skips it")]);
  expect(find("bug-fix: openai/gpt-6.2-sol -> auto\n")).toEqual([expect.stringContaining("cannot be part of a chain")]);
  expect(find("bug-fix: openai/gpt-6.2-sol -> anthropic/claude-opus-5-5\nhillclimb: openai/gpt-6.2-sol -> anthropic/claude-fable-5-2\n")).toEqual([
    expect.stringContaining("hillclimb: another role already has a different chain"),
  ]);
});
