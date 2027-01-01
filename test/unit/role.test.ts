import { expect, test } from "bun:test";
import { roleOf, roleOfCall, roleOfModel, withRole } from "../../src/role.ts";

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

test("finds the role in the call itself", () => {
  const call = (id: string, input: unknown) => ({ type: "assistant", content: [{ type: "text", text: "" }, { type: "tool", id, state: { input } }] });
  const messages = [{ type: "user" }, call("1", { role: "bug-fix" }), call("2", { agent: "x" }), call("3", "{\"ro")];
  expect(["1", "2", "3", "4"].map((id) => roleOfCall(messages, id))).toEqual(["bug-fix", undefined, undefined, undefined]);
});

test("the tool asks for a role, and keeps its own fields", () => {
  const input = withRole({ type: "object", properties: { agent: {} }, required: ["agent"] }, ["bug-fix"]) as any;
  expect(Object.keys(input.properties)).toEqual(["agent", "role"]);
  expect(input.properties.role.enum).toEqual(["bug-fix", "none"]);
  expect(input.required).toEqual(["agent", "role"]);
});
