// Checks presets: the file, the switch for one session, and what subagents and backups do with it.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startMock } from "./mock.ts";
import { createHome, PACKAGE, startOpenCode, until } from "./opencode.ts";

const CONFIG = `{
  // The default for new sessions.
  "preset": "quality",
  "presets": {
    "quality": { "bug-fix": { "model": [{ "id": "alpha/http401-q", "variant": "high" }, { "id": "alpha/ok-q" }] } },
    "cheap": { "extends": "quality", "bug-fix": { "model": ["alpha/http401-c", "alpha/ok-c"] }, "swarm workers": "alpha/ok-c" },
  },
}`;
const out = mkdtempSync(join(tmpdir(), "opencode2-pstack-preset-"));
const mock = startMock(out);
let opencode: Awaited<ReturnType<typeof startOpenCode>>;

beforeAll(async () => {
  const ids = ["parent", "http401-q", "http401-c", "ok-q", "ok-c", "ok-old"];
  const models = Object.fromEntries(ids.map((id) => [id, { limit: { context: 200_000, output: 4_000 }, variants: [{ id: "high", settings: { reasoningEffort: "high" } }] }]));
  opencode = await startOpenCode(
    createHome(
      {
        model: "alpha/parent",
        plugins: [PACKAGE],
        providers: { alpha: { env: ["MOCK_KEY"], package: "@opencode/ai/providers/openai-compatible", settings: { baseURL: `${mock.url}/alpha/v1` }, models } },
        permissions: [{ action: "*", resource: "*", effect: "allow" }],
      },
      { "config/opencode/opencode2-pstack.jsonc": CONFIG, "config/opencode/pstack-models.md": "bug-fix: alpha/ok-old\n" },
    ),
  );
}, 60_000);

afterAll(async () => {
  await opencode?.stop();
  mock.stop();
  rmSync(out, { recursive: true, force: true });
});

const open = async (title: string) => (await opencode.api("POST", "/api/session", { title, location: { directory: opencode.project } })).id as string;
const command = (id: string, name: string, text = "") => opencode.api("POST", `/api/session/${id}/command`, { name: `pstack:${name}`, text });
const wait = (id: string) => opencode.api("POST", `/api/experimental/session/${id}/wait`);
const inbox = async (id: string) => ((await opencode.api("GET", `/api/session/${id}/inbox`)) as any[]).map((item) => item.payload.text as string);
/** The model list that the session's instructions hold. */
async function listed(id: string) {
  const entries: any[] = await opencode.api("GET", `/api/experimental/session/${id}/instructions/entries`);
  return (entries.find((entry) => entry.key === "pstack")?.value ?? "").split("Role models.")[1] as string;
}

test("a switch reaches one session at once, without a model call", async () => {
  const [one, two] = [await open("one"), await open("two")];
  for (const id of [one, two]) {
    await command(id, "unslop", "[[switch]] hello");
    await wait(id);
    expect(await listed(id)).toContain("preset `quality`");
    expect(await listed(id)).toContain("- bug-fix: alpha/http401-q#high (if it fails: alpha/ok-q)");
  }
  const calls = mock.calls.length;
  await command(one, "preset", "cheap");
  expect(await listed(one)).toContain("- bug-fix: alpha/http401-c (if it fails: alpha/ok-c)");
  expect(await inbox(one)).toEqual([expect.stringContaining('now uses the preset "cheap"')]);
  expect(await listed(two)).toContain("preset `quality`");
  expect(mock.calls.length).toBe(calls);
}, 60_000);

test("a switch before the first pstack skill counts too", async () => {
  const id = await open("early");
  await command(id, "preset", "cheap");
  await command(id, "unslop", "[[early]] hello");
  await wait(id);
  expect(await listed(id)).toContain("- swarm workers: alpha/ok-c");
}, 60_000);

test("an unknown name changes nothing, and lists the presets", async () => {
  const id = await open("unknown");
  await command(id, "preset", "nope");
  expect(await inbox(id)).toEqual([expect.stringContaining("The presets: quality, cheap.")]);
  await command(id, "unslop", "[[unknown]] hello");
  await wait(id);
  expect(await listed(id)).toContain("preset `quality`");
}, 60_000);

test("without a name it asks, and only the newest question stays open", async () => {
  const id = await open("ask");
  await command(id, "preset");
  await command(id, "preset");
  const forms: any[] = await opencode.api("GET", `/api/session/${id}/form`);
  expect(forms).toHaveLength(1);
  expect(forms[0].fields[0].options.map((option: any) => [option.value, option.description])).toEqual([["quality", "this session, default"], ["cheap", ""]]);
  await opencode.api("POST", `/api/session/${id}/form/${forms[0].id}/reply`, { answer: { preset: "cheap" } });
  await until("the choice", async () => (await inbox(id)).find((text) => text.includes('"cheap"')));
}, 60_000);

test("a subagent keeps its preset and its backups when the parent switches", async () => {
  const id = await open("child");
  await command(id, "preset", "cheap");
  await command(id, "unslop", "[[child]] SPAWN pstack:generalPurpose alpha/http401-c END");
  const child = await until("the subagent", async () => (await opencode.api("GET", `/api/session?parentID=${id}`))[0]);
  await until("the backup", async () => mock.calls.find((call) => call.tag === "child" && call.ref === "alpha/ok-c"));
  await wait(child.id);
  await command(id, "preset", "quality");
  expect(await listed(id)).toContain("preset `quality`");
  await opencode.api("POST", `/api/session/${child.id}/prompt`, { text: "more" });
  await wait(child.id);
  expect(await listed(child.id)).toContain("preset `cheap`");
}, 60_000);
