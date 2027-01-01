import { expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "../..");
const names = (folder: string) => readdirSync(join(ROOT, "vendor", folder)).filter((name) => !name.startsWith("."));
const pstack = [...names("pstack/skills"), ...names("pstack/automations/benny/skills")];
const skills = [...pstack, ...names("cursor-team-kit/skills")];
const isPrinciple = (name: string) => name.startsWith("principle-");

const read = (file: string) => readFileSync(join(ROOT, file), "utf8");
const pages = (language: string) => readdirSync(join(ROOT, "docs", language)).sort();

test.each([["README.md", "docs/en/skills.md"], ["README.zh-TW.md", "docs/zh-TW/skills.md"]])("%s and %s count the skills right, and list each one", (readme, list) => {
  const text = read(list);
  const listed = [...text.matchAll(/^\| `\/pstack:([\w-]+)` \|/gm)].map((match) => match[1]);
  expect(listed.sort()).toEqual([...skills.filter((name) => !isPrinciple(name)), "approve", "coordinator", "evidence", "loop", "noodle-mode", "preset", "review", "skip-gate"].sort());
  for (const count of [skills.length, pstack.length]) expect(read(readme)).toMatch(new RegExp(`\\b${count}\\b`));
  expect(text).toMatch(new RegExp(`\\b${skills.filter(isPrinciple).length}\\b`));
});

test("both languages have the same pages", () => {
  expect(pages("zh-TW")).toEqual(pages("en"));
});

// The anchors that GitHub gives to the headings of a page.
const anchors = (text: string) =>
  [...text.replace(/^```[\s\S]*?^```/gm, "").matchAll(/^#+ (.+)$/gm)].map((match) => match[1].toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, "").replace(/\s/g, "-"));

test.each(["README.md", "README.zh-TW.md", ...["en", "zh-TW"].flatMap((language) => pages(language).map((page) => `docs/${language}/${page}`))])("the links in %s lead somewhere", (file) => {
  const broken = [...read(file).matchAll(/\]\((?!https?:)([^)#]*)(?:#([^)]+))?\)/g)].filter(([, path, anchor]) => {
    const target = path ? join(dirname(file), path) : file;
    return !existsSync(join(ROOT, target)) || (anchor && !anchors(read(target)).includes(anchor));
  });
  expect(broken.map(([link]) => link)).toEqual([]);
});
