// Checks where a subagent works when its brief names a worktree.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { $ } from "bun";
import { startMock } from "./mock.ts";
import { createHome, PACKAGE, startOpenCode, until } from "./opencode.ts";

const out = mkdtempSync(join(tmpdir(), "opencode2-pstack-where-"));
const mock = startMock(out);
let opencode: Awaited<ReturnType<typeof startOpenCode>>;
let worktree: string;

/** A server with a project that has a linked worktree. Without `permissions`, OpenCode's defaults apply. */
async function startWithWorktree(permissions?: object[]) {
  const models = Object.fromEntries(["parent", "where", "writer"].map((id) => [id, { limit: { context: 200_000, output: 4_000 } }]));
  const home = createHome({
    model: "alpha/parent",
    plugins: [PACKAGE],
    providers: { alpha: { env: ["MOCK_KEY"], package: "@opencode/ai/providers/openai-compatible", settings: { baseURL: `${mock.url}/alpha/v1` }, models } },
    ...(permissions ? { permissions } : {}),
  });
  const tree = join(home.home, "tree");
  await $`git init -q && git -c user.name=t -c user.email=t@t commit -q --allow-empty -m first && git worktree add -q ${tree}`.cwd(home.project).quiet();
  return { server: await startOpenCode(home), tree };
}

beforeAll(async () => {
  const started = await startWithWorktree([{ action: "*", resource: "*", effect: "allow" }]);
  [opencode, worktree] = [started.server, started.tree];
}, 60_000);

afterAll(async () => {
  await opencode?.stop();
  mock.stop();
  rmSync(out, { recursive: true, force: true });
});

/** Runs a parent whose model starts one subagent, and gives the result of that call. */
async function spawn(tag: string, agent: string, path = "", command = "pstack:unslop", child = "where", server = opencode) {
  const { id } = await server.api("POST", "/api/session", { title: tag, location: { directory: server.project } });
  const text = `[[${tag}]] SPAWN ${agent} alpha/${child} ${path} END`;
  if (command) await server.api("POST", `/api/session/${id}/command`, { name: command, text });
  else await server.api("POST", `/api/session/${id}/prompt`, { text });
  const state = await until(`${tag} call`, async () => {
    const messages: any[] = await server.api("GET", `/api/session/${id}/message`);
    const call = messages.flatMap((message) => (Array.isArray(message.content) ? message.content : [])).find((part) => part.type === "tool" && part.name === "subagent");
    return ["completed", "error"].includes(call?.state.status) ? call.state : undefined;
  });
  const children: any[] = await server.api("GET", `/api/session?parentID=${id}`);
  return { id, state, children };
}

const placeOf = (tag: string) => until(`${tag} folder`, async () => (existsSync(join(out, tag)) && readFileSync(join(out, tag), "utf8").trim()) || undefined);

test("a subagent starts in the worktree, and its parent still hears from it", async () => {
  const { id, children } = await spawn("tree", "pstack:poteto-agent", worktree);
  expect(await placeOf("tree")).toBe(realpathSync(worktree));
  expect(children.map((child) => child.agent)).toEqual(["pstack:poteto-agent"]);
  const result = await until("the result", async () => ((await opencode.api("GET", `/api/session/${id}/message`)) as any[]).find((message) => message.metadata?.source === "subagent"));
  expect(result.text).toContain("LOOKED");
}, 60_000);

test("without a worktree line, a subagent stays in its parent's folder", async () => {
  await spawn("stay", "pstack:poteto-agent");
  expect(await placeOf("stay")).toBe(realpathSync(opencode.project));
}, 60_000);

test("a wrong worktree stops the subagent before it exists, and says why", async () => {
  const { state, children } = await spawn("wrong", "pstack:poteto-agent", join(opencode.home, "missing"));
  expect(state.status).toBe("error");
  expect(JSON.stringify(state.error)).toContain("pstack did not start the subagent");
  expect(children).toEqual([]);
  expect(existsSync(join(out, "wrong"))).toBe(false);
}, 60_000);

test("the main checkout does not count as a worktree", async () => {
  const { state, children } = await spawn("main", "pstack:poteto-agent", opencode.project);
  expect(JSON.stringify(state.error)).toContain("is a main checkout");
  expect(children).toEqual([]);
}, 60_000);

test("a short agent name starts pstack's agent", async () => {
  const { children } = await spawn("short", "poteto-agent");
  expect(children.map((child) => child.agent)).toEqual(["pstack:poteto-agent"]);
}, 60_000);

test("a session without pstack keeps its folder", async () => {
  await spawn("other", "general", worktree, "");
  expect(await placeOf("other")).toBe(realpathSync(opencode.project));
}, 60_000);

test("with OpenCode's default permissions, a subagent writes in its worktree without a question", async () => {
  const { server, tree } = await startWithWorktree();
  try {
    const { children } = await spawn("asks", "pstack:poteto-agent", tree, "pstack:unslop", "writer", server);
    await until("the write to end", async () => {
      const messages: any[] = await server.api("GET", `/api/session/${children[0].id}/message`);
      const call = messages.flatMap((message) => (Array.isArray(message.content) ? message.content : [])).find((part) => part.name === "write");
      const asked: any[] = await server.api("GET", `/api/session/${children[0].id}/permission`);
      if (asked.length) throw new Error(`OpenCode asks: ${JSON.stringify(asked)}`);
      return ["completed", "error"].includes(call?.state.status) || undefined;
    });
    expect(readFileSync(join(tree, "asks.txt"), "utf8")).toBe("made by a subagent");
    expect(existsSync(join(server.project, "asks.txt"))).toBe(false);
  } finally {
    await server.stop();
  }
}, 60_000);
