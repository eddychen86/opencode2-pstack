import { expect, test } from "bun:test";
import { modelLine, tasksOf } from "../../src/lines.ts";

test("a model line has no provider, and counts the backups that are left", () => {
  const seats = [["a/x#high", "b/y", "c/z"], ["a/w"]];
  expect(modelLine("a/x#high", seats)).toEqual({ model: "x", effort: "high", backups: "+2 backups" });
  expect(modelLine("b/y", seats)).toEqual({ model: "y", effort: "", backups: "+1 backup" });
  expect(modelLine("openrouter/v/other#low", seats)).toEqual({ model: "v/other", effort: "low", backups: "" });
  expect(modelLine(undefined, seats).model).toBe("session's model");
});

test("only the subagents that run now are tasks, the oldest first", () => {
  const session = (id: string, created: number) => ({ id, title: `Task ${id}`, agent: "pstack:verifier", model: { providerID: "a", id: "opus", variant: "default" }, time: { created } });
  const tasks = tasksOf([session("main", 0), session("new", 3), session("done", 2), session("old", 1), undefined], "main", (id) => (id === "done" ? "idle" : "running"));
  expect(tasks.map(({ id }) => id)).toEqual(["old", "new"]);
  expect(tasks[0]).toEqual({ id: "old", title: "Task old", agent: "verifier", model: "a/opus" });
});
