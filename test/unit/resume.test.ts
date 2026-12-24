import { expect, test } from "bun:test";
import { loadedSkills, resumeNote } from "../../src/resume.ts";

const skills = ["poteto-mode", "how", "tdd", "why"].map((name) => ({ id: `pstack-${name}`, path: `/pkg/skills/${name}/SKILL.md` }));
const tool = (name: string, state: object) => ({ type: "assistant", content: [{ type: "text", text: "x" }, { type: "tool", name, state }] });

test("finds skills that a command attached, the skill tool loaded, or a read opened", () => {
  const messages = [
    { type: "user", skills: [{ id: "pstack-how" }, { id: "someone-elses" }] },
    { type: "user" },
    tool("skill", { status: "completed", input: { id: "poteto-mode" }, metadata: { name: "pstack-poteto-mode" } }),
    tool("read", { status: "completed", input: { path: "/pkg/skills/why/SKILL.md" } }),
    tool("skill", { status: "error", input: { id: "pstack-tdd" } }),
    { type: "idle" },
  ];
  expect(loadedSkills(messages, skills)).toEqual(["pstack-poteto-mode", "pstack-how", "pstack-why"]);
});

test("a second compaction keeps the skills that the first note named", () => {
  const first = resumeNote(["pstack-poteto-mode", "pstack-how"]);
  expect(loadedSkills([{ type: "user", skills: [{ id: "pstack-tdd" }] }], skills, first)).toEqual(["pstack-poteto-mode", "pstack-how", "pstack-tdd"]);
});

test("asks for poteto-mode again only when the session used it", () => {
  expect(resumeNote(["pstack-poteto-mode"])).toContain("load `pstack-poteto-mode` with the `skill` tool");
  expect(resumeNote(["pstack-poteto-mode"])).not.toContain("Loaded earlier");
  expect(resumeNote(["pstack-how"])).not.toContain("poteto-mode");
});
