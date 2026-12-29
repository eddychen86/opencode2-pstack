import { expect, test } from "bun:test";
import { choosePreset, parseConfig } from "../../src/presets.ts";

const ROLES = ["bug-fix", "swarm workers", "arena runners"];
const read = (text: string) => parseConfig(text, ROLES);
const rolesOf = (text: string, name = "a") => Object.fromEntries(read(text).presets.get(name) ?? []);

test("reads every way to write a model", () => {
  const cases: [string, string[]][] = [
    [`"x/m#high"`, ["x/m#high"]],
    [`"x/m#high -> y/n"`, ["x/m#high -> y/n"]],
    [`{ "model": "x/m" }`, ["x/m"]],
    [`{ "model": "x/m", "variant": "high" }`, ["x/m#high"]],
    [`{ "model": { "id": "x/m", "variant": "high" } }`, ["x/m#high"]],
    [`{ "model": [{ "id": "x/m", "variant": "high" }, { "id": "y/n" }, "z/o#low"] }`, ["x/m#high -> y/n -> z/o#low"]],
    [`["x/m", { "model": ["y/n", "z/o"] }]`, ["x/m", "y/n -> z/o"]],
    [`"inherit-parent"`, ["inherit-parent"]],
  ];
  for (const [value, expected] of cases) expect(rolesOf(`{ "presets": { "a": { "bug-fix": ${value} } } }`)).toEqual({ "bug-fix": expected });
});

test("reads comments and trailing commas", () => {
  expect(rolesOf(`{ // mine\n "presets": { "a": { /* cheap */ "bug-fix": "x/m", }, }, }`)).toEqual({ "bug-fix": ["x/m"] });
});

test("a preset changes only some roles of the one it extends", () => {
  const text = `{ "presets": { "a": { "extends": "b", "bug-fix": "x/a" }, "b": { "extends": "c", "bug-fix": "x/b", "fallback": "x/b" }, "c": { "swarm workers": "x/c" } } }`;
  expect(rolesOf(text)).toEqual({ "swarm workers": ["x/c"], "bug-fix": ["x/a"], fallback: ["x/b"] });
  expect(read(text).problems).toEqual([]);
});

test("picks the session's preset, then the default, then the first", () => {
  const text = (head: string) => `{ ${head} "presets": { "a": { "bug-fix": "x/a" }, "b": { "bug-fix": "x/b" } } }`;
  expect(choosePreset(read(text(`"preset": "b",`)), "a").name).toBe("a");
  expect(choosePreset(read(text(`"preset": "b",`))).name).toBe("b");
  expect(choosePreset(read(text(""))).name).toBe("a");
  const gone = choosePreset(read(text(`"preset": "b",`)), "old");
  expect([gone.name, gone.problems]).toEqual(["b", [expect.stringContaining("`old` is gone")]]);
});

test("names what is wrong, and keeps what is right", () => {
  const cases: [string, string, Record<string, string[]>][] = [
    [`{ "presets": { "a": { "bug-fix": "x/m" `, "cannot be read (", {}],
    [`[]`, "not an object", {}],
    [`{}`, "no presets", {}],
    [`{ "presets": { "a": "x/m" } }`, "Preset `a` is not an object", {}],
    [`{ "preset": "z", "presets": { "a": { "bug-fix": "x/m" } } }`, "`z` does not exist, so `a`", { "bug-fix": ["x/m"] }],
    [`{ "presets": { "a": { "bugfix": "x/m", "swarm workers": "x/m" } } }`, "unknown role `bugfix`", { "swarm workers": ["x/m"] }],
    [`{ "presets": { "a": { "bug-fix": { "model": 3 }, "swarm workers": "x/m" } } }`, "value of `bug-fix` is not a model", { "swarm workers": ["x/m"] }],
    [`{ "presets": { "a": { "bug-fix": [] } } }`, "value of `bug-fix` is not a model", {}],
    [`{ "presets": { "a": { "extends": "z", "bug-fix": "x/m" } } }`, "there is no such preset", { "bug-fix": ["x/m"] }],
    [`{ "presets": { "a": { "extends": "a", "bug-fix": "x/m" } } }`, "extend each other", { "bug-fix": ["x/m"] }],
  ];
  for (const [text, problem, roles] of cases) {
    expect(read(text).problems).toEqual([expect.stringContaining(problem)]);
    expect(rolesOf(text)).toEqual(roles);
  }
});
