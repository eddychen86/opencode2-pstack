import { expect, test } from "bun:test";
import { SENSITIVE } from "../../src/boundaries.ts";
import { currentVerdict, lintProblem, missingAnswer, surfaceProblem, type Submission, type Verdict } from "../../src/evidence.ts";
import { pullRequestOf } from "../../src/gate.ts";
import { checksProblem, patchOf, repoOf } from "../../src/github.ts";
import { hasOnlySettings } from "../../src/presets.ts";
import { readSettings } from "../../src/settings.ts";

test("the project's settings win over the user's, value by value", () => {
  const read = (...texts: (string | undefined)[]) => readSettings(texts.map((text, index) => ({ name: `file${index}`, text })));
  expect(read(undefined, undefined).gate).toEqual({ merge: "block", onePrPerBug: "block", uiDriver: "playwright", uiRecording: true, bombadil: false, noNewLintViolations: false, ciReruns: 1, sensitivePaths: [...SENSITIVE] });
  expect(read('{ "gate": { "merge": "off", "uiDriver": "browse" } }', '{ "gate": { "merge": "warn" }, } // ok').gate).toMatchObject({ merge: "warn", uiDriver: "browse" });
});

test("a wrong setting keeps the safe value, and is named", () => {
  const { gate, problems } = readSettings([{ name: "A", text: '{ "gate": { "merge": "no", "marge": "off" } }' }, { name: "B", text: '{\n"gate": {\n' }]);
  expect(gate.merge).toBe("block");
  expect(problems).toEqual(['A: `gate.merge` is "no", not "block" or "warn" or "off".', "A: `gate.marge` is not a setting.", expect.stringContaining("B cannot be read")]);
});

test("reads what to do after a bug fix", () => {
  const read = (prevention: unknown) => readSettings([{ name: "A", text: JSON.stringify({ prevention }) }]);
  expect(read({}).prevention).toEqual({ afterBugFix: "pr", weeklyScan: false });
  expect(read({ afterBugFix: "record", weeklyScan: true }).prevention).toEqual({ afterBugFix: "record", weeklyScan: true });
  expect(read({ afterBugFix: true, weekly: 1 })).toMatchObject({ prevention: { afterBugFix: "pr" }, problems: [expect.stringContaining('not "pr" or "record" or "off"'), expect.stringContaining("is not a setting")] });
  expect(read([]).problems).toEqual(["A: `prevention` is not an object."]);
});

test("the weekly report is off until the user turns it on", () => {
  const read = (report: unknown) => readSettings([{ name: "A", text: JSON.stringify({ report }) }]);
  expect(read({}).report).toEqual({ weekly: false });
  expect(read({ weekly: true }).report).toEqual({ weekly: true });
  expect(read({ weekly: "yes" })).toMatchObject({ report: { weekly: false }, problems: [expect.stringContaining("not true or false")] });
});

test("both files add sensitive paths, and only the user's takes a built-in one away", () => {
  const read = (user: unknown, project: unknown) =>
    readSettings([
      { name: "user", isUser: true, text: JSON.stringify({ gate: user }) },
      { name: "project", text: JSON.stringify({ gate: project }) },
    ]);
  const { gate, problems } = read({ sensitivePaths: ["!session", "admin"] }, { sensitivePaths: ["*.pem"], ciReruns: 0 });
  expect(problems).toEqual([]);
  expect(gate.sensitivePaths).toEqual([...SENSITIVE.filter((path) => path !== "session"), "admin", "*.pem"]);
  expect(gate.ciReruns).toBe(0);
  const refused = read({ sensitivePaths: ["!sesion"], ciReruns: -1 }, { sensitivePaths: ["!auth", "x"] });
  expect(refused.gate).toMatchObject({ ciReruns: 1, sensitivePaths: [...SENSITIVE, "x"] });
  expect(refused.problems).toEqual([expect.stringContaining("no built-in entry `sesion`"), expect.stringContaining("`gate.ciReruns` is -1"), expect.stringContaining("only the user's own file can")]);
  expect(read({ sensitivePaths: "auth" }, { sensitivePaths: [""] }).problems).toHaveLength(2);
});

test("a file with only gate settings says nothing about models", () => {
  expect(hasOnlySettings('{ "gate": {} }')).toBe(true);
  for (const text of ['{ "gate": {}, "presets": {} }', "{}", "{"]) expect(hasOnlySettings(text)).toBe(false);
});

test("the same change has the same patch wherever it sits, and any other change does not", () => {
  const diff = (line: number, blob: string, text: string) => `diff --git a/x b/x\nindex ${blob}..${blob}1 100644\n--- a/x\n+++ b/x\n@@ -${line},2 +${line},3 @@ function f() {\n a\n+${text}\n b\n`;
  expect(patchOf(diff(1, "abc", "new"))).toBe(patchOf(diff(90, "def", "new")));
  expect(patchOf(diff(1, "abc", "new"))).not.toBe(patchOf(diff(1, "abc", "\tnew")));
});

test("checks count as passed only when all of them are done and none failed", () => {
  const problem = (...statusCheckRollup: object[]) => checksProblem({ statusCheckRollup });
  expect(problem()).toBeUndefined();
  expect(problem({ status: "COMPLETED", conclusion: "SUCCESS" }, { status: "COMPLETED", conclusion: "SKIPPED" }, { state: "SUCCESS" })).toBeUndefined();
  expect(problem({ status: "QUEUED", conclusion: "" })).toContain("running");
  expect(problem({ state: "PENDING" })).toContain("running");
  expect(problem({ status: "IN_PROGRESS" }, { state: "FAILURE" })).toContain("1 of its checks failed");
});

test("reads the pull request from a brief and from its address", () => {
  expect(pullRequestOf("Check it.\nPR: https://github.com/o/r/pull/12\nMore.")).toBe("https://github.com/o/r/pull/12");
  expect(pullRequestOf("PR: `#12`")).toBe("12");
  expect(pullRequestOf("See PR: 12")).toBeUndefined();
  expect(repoOf("https://github.com/o/r/pull/12")).toBe("o/r");
  expect(repoOf("https://git.example.com/o/r/pull/12")).toBe("git.example.com/o/r");
});

test("a pass on a user interface answers for the checks that are on, and nothing else has to", () => {
  const missing = (values: Partial<Submission>, uiRecording = true, bombadil = false) =>
    missingAnswer({ pr: "1", result: "PASS", surface: "ui", report: "x", evidence: [{ type: "screenshot", path: "/a.png" }], ...values }, { uiRecording, bombadil });
  expect(missing({})).toContain("`noRecording`");
  expect(missing({}, false)).toBeUndefined();
  expect(missing({ noRecording: "No browser here." })).toBeUndefined();
  expect(missing({ evidence: [{ type: "recording", path: "/a.webm" }] })).toBeUndefined();
  for (const values of [{ result: "FAIL" }, { surface: "cli" }, { surface: "other" }] as const) expect(missing(values, true, true)).toBeUndefined();
  expect(missing({}, false, true)).toContain("`gate.bombadil` is on");
  expect(missing({ bombadil: "It did not run: no Chrome." }, false, true)).toBeUndefined();
});

test("the changed files decide what is a user interface", () => {
  const problem = (files: string[], values: Partial<Submission> = {}) => surfaceProblem({ pr: "1", result: "PASS", surface: "other", report: "x", evidence: [], ...values }, files);
  for (const file of ["index.html", "src/Cart.tsx", "a/style.scss", "App.vue"]) expect(problem(["cart.js", file], { noRecording: "Not needed." })).toContain(`\`${file}\``);
  expect(problem(["index.html"], { surface: "cli" })).toContain("surface is `ui`");
  for (const values of [{ surface: "ui" }, { result: "FAIL" }] as const) expect(problem(["index.html"], values)).toBeUndefined();
  expect(problem(["cart.js", "test/page.html", "src/Cart.test.tsx", "docs/a.css", "README.md"])).toBeUndefined();
});

test("a pass cannot add lint violations", () => {
  const problem = (values: Partial<Submission>) => lintProblem({ pr: "1", result: "PASS", surface: "other", report: "x", evidence: [], ...values });
  const lint = { command: "npm run lint", base: 3, head: 3, silenced: [] };
  expect(problem({})).toContain("`noLint`");
  for (const values of [{ lint }, { lint: { ...lint, head: 1 } }, { lint: { ...lint, base: undefined, head: 0 } }, { noLint: "The project has no linter." }, { result: "FAIL" }] as const) expect(problem(values as Partial<Submission>)).toBeUndefined();
  expect(problem({ lint: { ...lint, head: 4 } })).toContain("from 3 to 4");
  expect(problem({ lint: { ...lint, head: 4 }, noLint: "It is slow." })).toContain("from 3 to 4");
  expect(problem({ lint: { ...lint, base: undefined } })).toContain("`lint.base` is missing");
  expect(problem({ lint: { ...lint, silenced: ["a.ts:3"] } })).toContain("a.ts:3");
});

test("the newest verdict on the same content counts", () => {
  const verdicts = [["a", "3", "PASS"], ["b", "2", "FAIL"], ["b", "1", "PASS"]].map(([patch, at, result]) => ({ patch, at, result }) as Verdict);
  expect(currentVerdict(verdicts, { patch: "b" })?.result).toBe("FAIL");
  expect(currentVerdict(verdicts, { patch: "c" })).toBeUndefined();
});
