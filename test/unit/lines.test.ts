import { expect, test } from "bun:test";
import { helpersOf, seatLines } from "../../src/lines.ts";

test("a role shows its models without the provider, its backups, and equal seats once", () => {
  expect(seatLines([["a/opus#high", "b/sol"], ["openrouter/x/y"]])).toEqual([{ model: "opus", effort: "high", backups: "+1 backup" }, { model: "x/y", effort: "", backups: "" }]);
  expect(seatLines([["inherit-parent"], ["inherit-parent (opus is not available here)"], ["a/opus"]]).map(({ model }) => model)).toEqual(["session's model ×2", "opus"]);
});

test("subagents show the model they are on: the running ones first, then the last finished ones", () => {
  const session = (id: string, created: number) => ({ id, agent: "pstack:verifier", model: { providerID: "a", id: "opus", variant: "default" }, time: { created } });
  const sessions = [session("main", 0), ...Array.from({ length: 8 }, (_, index) => session(`s${index}`, index)), undefined];
  const helpers = helpersOf(sessions, "main", (id) => (id === "s0" ? "running" : "idle"));
  expect(helpers.map(({ id }) => id)).toEqual(["s0", "s7", "s6", "s5", "s4", "s3"]);
  expect(helpers[0]).toEqual({ id: "s0", agent: "verifier", model: "a/opus", isRunning: true });
});
