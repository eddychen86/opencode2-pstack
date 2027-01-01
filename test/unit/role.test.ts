import { expect, test } from "bun:test";
import { roleOf, roleOfModel } from "../../src/role.ts";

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
