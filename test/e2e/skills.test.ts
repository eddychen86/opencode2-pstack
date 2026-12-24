// Checks pstack next to skills and commands of the same name, and after a compaction.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startMock } from "./mock.ts";
import { createHome, PACKAGE, startOpenCode, until } from "./opencode.ts";

const mock = startMock(tmpdir());
let opencode: Awaited<ReturnType<typeof startOpenCode>>;

const userSkill = (name: string) => `---\nname: ${name}\ndescription: The user's own ${name}.\n---\n\nUSER_${name}\n`;

beforeAll(async () => {
  const models = Object.fromEntries(["ok", "skill-how", "skill-tdd", "skill-recall"].map((id) => [id, { limit: { context: 200_000, output: 4_000 } }]));
  opencode = await startOpenCode(
    createHome(
      {
        model: "alpha/ok",
        plugins: [join(import.meta.dir, "clash"), PACKAGE],
        providers: { alpha: { env: ["MOCK_KEY"], package: "@opencode/ai/providers/openai-compatible", settings: { baseURL: `${mock.url}/alpha/v1` }, models } },
      },
      {
        ".agents/skills/tdd/SKILL.md": userSkill("tdd"),
        ".agents/skills/recall/SKILL.md": readFileSync(join(PACKAGE, "vendor/pstack/skills/recall/SKILL.md"), "utf8"),
        "config/opencode/commands/why.md": "---\ndescription: The user's own why.\n---\nUSER_why\n",
      },
    ),
  );
  await until("pstack's tdd command", async () => (await commands()).has("pstack-tdd") || undefined);
}, 60_000);

afterAll(async () => {
  await opencode?.stop();
  mock.stop();
});

const commands = async () => new Map<string, string>((await opencode.here("/api/command")).map((item: any) => [item.name, item.description]));
const wait = (id: string) => opencode.api("POST", `/api/experimental/session/${id}/wait`);
const session = async (model = "ok"): Promise<string> =>
  (await opencode.api("POST", "/api/session", { title: "test", location: { directory: opencode.project }, model: { providerID: "alpha", id: model } })).id;
const entries = async (id: string) => new Map<string, string>((await opencode.api("GET", `/api/experimental/session/${id}/instructions/entries`)).map((item: any) => [item.key, item.value]));
const lastRequest = (tag: string) => mock.calls.filter((call) => call.messages.includes(`[[${tag}]]`)).at(-1)!.messages;

async function send(id: string, text: string, skills?: { id: string }[]) {
  await opencode.api("POST", `/api/session/${id}/prompt`, { text, skills });
  await wait(id);
}

async function run(id: string, name: string, text: string) {
  await opencode.api("POST", `/api/session/${id}/command`, { name, text });
  await wait(id);
}

test("a name that the user or another plugin has stays theirs, and pstack's gets the prefix", async () => {
  await until("pstack's why command", async () => (await commands()).has("pstack-why") || undefined);
  const found = await commands();
  expect(found.has("tdd")).toBe(false);
  expect(found.get("why")).toBe("The user's own why.");
  expect(found.get("loop")).toBe("Another plugin's loop.");
  expect(["pstack-tdd", "pstack-why", "pstack-loop", "how", "recall"].filter((name) => !found.has(name))).toEqual([]);
  expect(["pstack-how", "pstack-recall"].filter((name) => found.has(name))).toEqual([]);
}, 30_000);

test("the user's skill does not start pstack", async () => {
  const id = await session();
  await send(id, "[[theirs]] hello", [{ id: "tdd" }]);
  expect(lastRequest("theirs")).toContain("USER_tdd");
  expect((await entries(id)).size).toBe(0);
}, 30_000);

test("the prefixed command loads pstack's skill, and the instructions name it", async () => {
  const id = await session();
  await run(id, "pstack-tdd", "[[ours]] hello");
  expect(lastRequest("ours")).toContain("vendor/pstack/skills/tdd");
  expect(lastRequest("ours")).not.toContain("USER_tdd");
  expect((await entries(id)).get("pstack")).toContain("`/pstack-loop`, `/pstack-tdd`, `/pstack-why`");
}, 30_000);

test("a model that asks for a short name gets pstack's skill, unless the user has one", async () => {
  const load = async (name: string) => {
    const id = await session(`skill-${name}`);
    await send(id, `[[load-${name}]] hello`);
    return { request: lastRequest(`load-${name}`), active: (await entries(id)).has("pstack") };
  };
  const [how, tdd, recall] = await Promise.all(["how", "tdd", "recall"].map(load));
  expect(how.request).toContain("vendor/pstack/skills/how");
  expect(how.active).toBe(true);
  expect(tdd.request).toContain("USER_tdd");
  expect(tdd.active).toBe(false);
  expect(recall.request).toContain("vendor/pstack/skills/recall");
}, 30_000);

test("follows a skill that the user adds and removes while OpenCode runs", async () => {
  const dir = join(opencode.home, ".agents/skills/teach");
  expect((await commands()).has("teach")).toBe(true);
  mkdirSync(dir);
  writeFileSync(join(dir, "SKILL.md"), userSkill("teach"));
  await until("the prefix", async () => ((await commands()).has("pstack-teach") && !(await commands()).has("teach")) || undefined);
  rmSync(dir, { recursive: true });
  await until("the short name", async () => ((await commands()).has("teach") && !(await commands()).has("pstack-teach")) || undefined);
}, 60_000);

test("after a compaction, every request says which skills to load again", async () => {
  const id = await session();
  const compact = async () => {
    await send(id, `[[filler]] ${"lorem ipsum ".repeat(6_000)}`);
    await send(id, `[[filler]] ${"lorem ipsum ".repeat(6_000)}`);
    await opencode.api("POST", `/api/session/${id}/compact`, {});
    await wait(id);
  };
  const body = "# Poteto mode";
  await run(id, "poteto-mode", "[[before]] hello");
  await send(id, "[[before]] hello", [{ id: "pstack-how" }]);
  expect(lastRequest("before")).toContain(body);
  await compact();
  for (const tag of ["after-1", "after-2"]) {
    await send(id, `[[${tag}]] hello`);
    expect(lastRequest(tag)).not.toContain(body);
    expect(lastRequest(tag)).toContain("load `pstack-poteto-mode` with the `skill` tool");
    expect(lastRequest(tag)).toContain("Loaded earlier: `pstack-how`.");
  }
  await compact();
  await send(id, "[[after-3]] hello");
  expect(lastRequest("after-3")).toContain("load `pstack-poteto-mode` with the `skill` tool");
}, 60_000);

test("a compaction leaves a session without pstack alone", async () => {
  const id = await session();
  await send(id, `[[plain]] ${"lorem ipsum ".repeat(6_000)}`);
  await send(id, "[[plain]] hello");
  await opencode.api("POST", `/api/session/${id}/compact`, {});
  await wait(id);
  expect((await entries(id)).size).toBe(0);
}, 30_000);
