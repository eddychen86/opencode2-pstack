// Checks that the coordinator changes nothing itself, that its workers can, and that it stays the coordinator.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { $ } from "bun";
import { startMock } from "./mock.ts";
import { createHome, PACKAGE, startOpenCode, until } from "./opencode.ts";

const out = mkdtempSync(join(tmpdir(), "opencode2-pstack-coordinator-"));
const mock = startMock(out);
let opencode: Awaited<ReturnType<typeof startOpenCode>>;
const COORDINATOR = "pstack:coordinator";

beforeAll(async () => {
  const limit = { context: 200_000, output: 4_000 };
  const models = Object.fromEntries(["caller", "writer", "boss"].map((id) => [id, { limit }]));
  const home = createHome(
    {
      model: "alpha/caller",
      plugins: [PACKAGE],
      providers: { alpha: { env: ["MOCK_KEY"], package: "@opencode/ai/providers/openai-compatible", settings: { baseURL: `${mock.url}/alpha/v1` }, models } },
      permissions: [{ action: "*", resource: "*", effect: "allow" }],
      compaction: { auto: false, keep: { tokens: 500 } },
    },
    { "config/opencode/opencode2-pstack.jsonc": '{ "presets": { "plain": { "fallback": "alpha/caller" }, "own": { "coordinator": "alpha/boss" } } }' },
  );
  await $`git init -q -b main && git -c user.name=t -c user.email=t@t commit -q --allow-empty -m first`.cwd(home.project).quiet();
  opencode = await startOpenCode(home);
}, 60_000);

afterAll(async () => {
  await opencode?.stop();
  mock.stop();
  rmSync(out, { recursive: true, force: true });
});

const open = async () => (await opencode.api("POST", "/api/session", { title: "t", location: { directory: opencode.project } })).id as string;
const wait = (id: string) => opencode.api("POST", `/api/experimental/session/${id}/wait`);
const command = async (id: string, name: string, text = "") => {
  await opencode.api("POST", `/api/session/${id}/command`, { name, text });
  await wait(id);
};
const get = (id: string) => opencode.api("GET", `/api/session/${id}`);
const inbox = async (id: string) => ((await opencode.api("GET", `/api/session/${id}/inbox`)) as any[]).map((item) => item.payload.text as string).join("\n");
const send = async (id: string, text: string) => {
  await opencode.api("POST", `/api/session/${id}/prompt`, { text });
  await wait(id);
};
async function call(id: string, name: string, args: object) {
  await send(id, `CALL ${btoa(JSON.stringify({ name, args }))} END`);
  const messages: any[] = await opencode.api("GET", `/api/session/${id}/message`); // Newest first.
  const last = messages.flatMap((message) => (Array.isArray(message.content) ? message.content : [])).find((part) => part.type === "tool");
  return `${last.state.status} ${JSON.stringify(last.state.error ?? last.state)}`;
}
const shell = (id: string, line: string) => call(id, "shell", { command: line, description: "test" });
async function start(goal = "[[goal]] ship it") {
  const id = await open();
  await command(id, COORDINATOR, goal);
  return id;
}
const row = { phase: "a", decision: "split the goal", why: "two files", evidence: "none", result: "started" };

test("the coordinator reads, and changes nothing", async () => {
  const id = await start();
  expect((await get(id)).agent).toBe(COORDINATOR);
  const { tools } = mock.calls.findLast((item) => item.tag === "goal")!;
  for (const tool of ["write", "edit", "patch", "pstack_verdict"]) expect(tools).not.toContain(tool);
  expect(tools).toContain("pstack_log");
  expect(await shell(id, "git status --short")).toStartWith("completed");
  for (const line of ["git status > file", "touch file", "git commit --allow-empty -m x", "git push origin main"]) {
    const result = await shell(id, line);
    expect(result).toStartWith("error");
    expect(result).toContain("Give this step to a worker");
  }
  const code = 'return await tools.shell({ command: "touch file" })';
  expect(await call(id, "execute", { code })).toContain("Give this step to a worker");
  expect(await call(id, "write", { path: "file", content: "x" })).toStartWith("error");
  expect(existsSync(join(opencode.project, "file"))).toBe(false);
}, 60_000);

test("a worker needs a worktree, and can write there", async () => {
  const id = await start();
  const brief = { agent: "poteto-agent", description: "work", model: "alpha/writer" };
  expect(await call(id, "subagent", { ...brief, prompt: "[[made]] write" })).toContain("needs a worktree of its own");
  const tree = join(opencode.home, "made");
  expect(await shell(id, `git worktree add -b made ${tree}`)).toStartWith("completed");
  expect(await call(id, "subagent", { ...brief, prompt: `[[made]] write\nWorktree: ${tree}` })).toStartWith("completed");
  await until("the worker's file", async () => existsSync(join(tree, "made.txt")));
  const worker = mock.calls.find((item) => item.tag === "made" && item.ref === "alpha/writer")!;
  expect(worker.tools).toContain("write");
  expect(worker.tools).toContain("pstack_log");
  expect(existsSync(join(opencode.project, "made.txt"))).toBe(false);
}, 60_000);

test("after a compaction it is still the coordinator, and knows the log", async () => {
  const id = await start();
  expect(await call(id, "pstack_log", row)).toStartWith("completed");
  const file = join(opencode.home, "data/opencode2-pstack/project", id, "decisions.tsv");
  expect(readFileSync(file, "utf8")).toContain("\ta\tsplit the goal\ttwo files\tnone\tstarted\n");
  for (let i = 0; i < 2; i++) await send(id, `[[filler]] ${"lorem ipsum ".repeat(6_000)}`);
  await opencode.api("POST", `/api/session/${id}/compact`, {});
  await wait(id);
  await send(id, "[[later]] where are we?");
  const { messages, tools } = mock.calls.findLast((item) => item.tag === "later")!;
  expect(messages).toContain("You are still the coordinator");
  expect(messages).toContain(file);
  expect(messages).toContain("split the goal");
  expect(tools).not.toContain("write");
  expect(await shell(id, "touch file")).toStartWith("error");
}, 60_000);

test("off gives the session its agent and its model back", async () => {
  const id = await open();
  await opencode.api("POST", `/api/session/${id}/command`, { name: "pstack:preset", text: "own" });
  await command(id, "pstack:unslop", "hello");
  const before = await get(id);
  await command(id, COORDINATOR, "ship it");
  expect(mock.calls.at(-1)!.ref).toBe("alpha/boss");
  await command(id, COORDINATOR, "off");
  await send(id, "hello again");
  expect((await get(id)).agent).toBe(before.agent ?? "build");
  const { ref, tools } = mock.calls.at(-1)!;
  expect(ref).toBe("alpha/caller");
  expect(tools).toContain("write");
  expect(tools).not.toContain("pstack_log");
  expect(await shell(id, "true > file-after")).toStartWith("completed");
}, 60_000);

test("without a goal nothing changes", async () => {
  const id = await open();
  await command(id, COORDINATOR);
  expect(await inbox(id)).toContain("Name the goal");
  await command(id, COORDINATOR, "off");
  expect(await inbox(id)).toContain("is not a coordinator");
  expect((await get(id)).agent).not.toBe(COORDINATOR);
}, 60_000);
