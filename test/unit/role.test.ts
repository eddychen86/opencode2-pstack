import { expect, test } from "bun:test";
import { callsUpTo, modelFor, roleOf, roleOfModel, withRole } from "../../src/role.ts";

test("reads the role line of a brief, and only a role that exists", () => {
  const roles = ["feature, refactoring", "bug-fix"];
  expect(roleOf("You are a subagent.\nRole: feature, refactoring \nDo it.", roles)).toBe("feature, refactoring");
  expect(roleOf("Role: `Bug-fix`", roles)).toBe("bug-fix");
  expect(roleOf("Role: tester", roles)).toBeUndefined();
  expect(roleOf("Your Role: bug-fix", roles)).toBeUndefined();
});

test("a model names a role only when no other role starts on it", () => {
  const roles = [{ role: "bug-fix", seats: [["a/x#high", "b/y"]] }, { role: "hillclimb", seats: [["a/z"]] }, { role: "perf-issue", seats: [["a/z"]] }];
  expect(roleOfModel("a/x#high", roles)).toBe("bug-fix");
  expect(roleOfModel("a/z", roles)).toBeUndefined();
  expect(roleOfModel("b/y", roles)).toBeUndefined();
  expect(roleOfModel(undefined, roles)).toBeUndefined();
});

test("reads the calls up to this one, without the ones that started nothing or went on", () => {
  const call = (id: string, input: unknown, status = "completed") => ({ type: "tool", name: "subagent", id, state: { status, input } });
  const messages = [
    { type: "user" },
    { type: "assistant", content: [{ type: "text" }, call("1", { role: "bug-fix" }), call("2", { role: "bug-fix" }, "error"), call("3", { sessionID: "s" })] },
    { type: "assistant", content: [call("4", { role: "bug-fix", model: "a/x", keepModel: true }, "running"), call("5", { role: "bug-fix" })] },
  ];
  expect(callsUpTo(messages, "4")).toEqual([{ role: "bug-fix", keepModel: false }, { role: "bug-fix", model: "a/x", keepModel: true }]);
  expect(callsUpTo(messages, "other")).toEqual([]);
});

const auto = { keepModel: false };
const named = (model: string, keepModel = false) => ({ model, keepModel });

test("a role fills in its model, and its first one when it has backups", () => {
  expect(modelFor("bug-fix", [["a/x#high", "b/y"]], [auto])).toBe("a/x#high");
  expect(modelFor("bug-fix", [["a/x#high"]], [auto, auto, auto])).toBe("a/x#high");
  expect(modelFor("bug-fix", [["inherit-parent"]], [auto])).toBeUndefined();
  expect(modelFor("bug-fix", [["inherit-parent (a/x is not available here)"]], [auto])).toBeUndefined();
});

test("the calls for a panel get its seats in order, around the ones that a call picked", () => {
  const seats = [["a/x#high"], ["b/y"], ["b/y"]];
  const nth = (...calls: Parameters<typeof modelFor>[2]) => calls.map((_, index) => modelFor("arena runners", seats, calls.slice(0, index + 1)));
  expect(nth(auto, auto, auto, auto)).toEqual(["a/x#high", "b/y", "b/y", "a/x#high"]);
  expect(nth(named("b/y"), auto, auto)).toEqual(["b/y", "a/x#high", "b/y"]);
  expect(nth(named("c/z", true), auto, auto)).toEqual(["c/z", "a/x#high", "b/y"]);
});

test("a model that is not the role's stops the call, unless the call says to keep it", () => {
  const seats = [["a/x#medium", "b/y"]];
  for (const model of ["a/x#high", "a/x", "b/y"]) expect(() => modelFor("bug-fix", seats, [named(model)])).toThrow(`names \`${model}\``);
  expect(modelFor("bug-fix", seats, [named("a/x#high", true)])).toBe("a/x#high");
  expect(modelFor("bug-fix", [["inherit-parent"]], [named("a/x")])).toBe("a/x");
});

test("the tool asks for a role, and keeps its own fields", () => {
  const input = withRole({ type: "object", properties: { agent: {} }, required: ["agent"] }, ["bug-fix"]) as any;
  expect(Object.keys(input.properties)).toEqual(["agent", "model", "role", "keepModel"]);
  expect(input.properties.role.enum).toEqual(["bug-fix", "none"]);
  expect(input.required).toEqual(["agent", "role"]);
});
