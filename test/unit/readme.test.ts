import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "../..");
const names = (folder: string) => readdirSync(join(ROOT, "vendor", folder)).filter((name) => !name.startsWith("."));
const pstack = [...names("pstack/skills"), ...names("pstack/automations/benny/skills")];
const skills = [...pstack, ...names("cursor-team-kit/skills")];
const isPrinciple = (name: string) => name.startsWith("principle-");

test.each(["README.md", "README.zh-TW.md"])("%s lists every skill, and counts them right", (file) => {
  const text = readFileSync(join(ROOT, file), "utf8");
  const listed = [...text.matchAll(/^\| `\/pstack:([\w-]+)` \|/gm)].map((match) => match[1]);
  expect(listed.sort()).toEqual([...skills.filter((name) => !isPrinciple(name)), "approve", "coordinator", "evidence", "loop", "noodle-mode", "preset", "review", "skip-gate"].sort());
  for (const count of [skills.length, pstack.length, skills.filter(isPrinciple).length]) expect(text).toMatch(new RegExp(`\\b${count}\\b`));
});
