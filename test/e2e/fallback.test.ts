// Runs the plugin in a private OpenCode server against fake providers. No real model is called.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startMock } from "./mock.ts";
import { createHome, PACKAGE, startOpenCode, until } from "./opencode.ts";

const MODELS_FILE = `
feature, refactoring: alpha/http401-a#high -> beta/ok-auth#medium
bug-fix: alpha/http503-a -> beta/ok-busy
perf-issue: alpha/http403-a -> alpha/http401-b -> beta/http400-c
hillclimb: alpha/tool-http401-a -> beta/ok-tool
judgment and prose: alpha/ok-a -> beta/ok-never
swarm workers: alpha/hang-a -> beta/ok-never
arena runners: alpha/http429-long -> beta/ok-limit, beta/ok-seat#meduim
arena cross-judge pool: alpha/filter-a -> beta/ok-never, alpha/midstream-a -> beta/ok-stream, down/any -> beta/ok-network
interrogate reviewers: alpha/http503-1 -> beta/http503-2 -> alpha/http503-3 -> beta/ok-last, alpha/steered -> beta/ok-never
fallback: beta/ok-main#low
`;

const sideEffects = mkdtempSync(join(tmpdir(), "opencode2-pstack-tools-"));
const mock = startMock(sideEffects);
let opencode: Awaited<ReturnType<typeof startOpenCode>>;

function provider(name: string, baseURL = `${mock.url}/${name}/v1`) {
  const ids = [...new Set([...`${MODELS_FILE} ${name}/parent ${name}/http401-main`.matchAll(new RegExp(`${name}/([\\w-]+)`, "g"))].map((match) => match[1]))];
  const variants = ["low", "medium", "high"].map((id) => ({ id, settings: { reasoningEffort: id } }));
  const models = Object.fromEntries(ids.map((id) => [id, { name: id, limit: { context: 200_000, output: 4_000 }, variants }]));
  return { name, env: ["MOCK_KEY"], package: "@opencode/ai/providers/openai-compatible", settings: { baseURL }, models };
}

beforeAll(async () => {
  opencode = await startOpenCode(
    createHome(
      {
        model: "alpha/parent",
        plugins: [join(import.meta.dir, "steer"), PACKAGE],
        providers: { alpha: provider("alpha"), beta: provider("beta"), down: provider("down", "http://127.0.0.1:9/v1") },
        permissions: [{ action: "*", resource: "*", effect: "allow" }],
      },
      { "config/opencode/pstack-models.md": MODELS_FILE },
    ),
  );
});

afterAll(async () => {
  await opencode?.stop();
  mock.stop();
  rmSync(sideEffects, { recursive: true, force: true });
});

const messages = (id: string) => opencode.api("GET", `/api/session/${id}/message`) as Promise<any[]>;
const wait = (id: string) => opencode.api("POST", `/api/experimental/session/${id}/wait`);
const refs = (tag: string) => mock.calls.filter((call) => call.tag === tag && !call.ref.endsWith("/parent")).map((call) => call.ref);
const session = (model: string) => {
  const [providerID, id] = model.split("/");
  return opencode.api("POST", "/api/session", { title: "test", location: { directory: opencode.project }, model: { providerID, id } });
};
const usePstack = (id: string, text: string) => opencode.api("POST", `/api/session/${id}/command`, { name: "pstack:unslop", text });

/** A pstack session whose model calls `subagent` with this model, the way a pstack skill does. */
async function spawn(tag: string, model: string) {
  const parent = await session("alpha/parent");
  await usePstack(parent.id, `[[${tag}]] SPAWN pstack:generalPurpose ${model} END`);
  const child = await until(`${tag} child`, async () => (await opencode.api("GET", `/api/session?parentID=${parent.id}`))[0]);
  return { parent: parent.id as string, child: child.id as string };
}

async function delegate(tag: string, model: string) {
  const { parent, child } = await spawn(tag, model);
  const result = await until(`${tag} result`, async () => (await messages(parent)).find((message) => message.metadata?.source === "subagent"));
  await wait(parent);
  const notes = (await messages(parent)).filter((message) => message.text?.startsWith("pstack moved subagent")).map((message) => message.description);
  return { state: result.metadata.state, text: result.text as string, notes: notes.sort(), calls: refs(tag), child };
}

test.concurrent("401: moves to the next provider at once, with that model's own effort", async () => {
  const run = await delegate("auth", "alpha/http401-a#high");
  expect(run.calls).toEqual(["alpha/http401-a", "beta/ok-auth"]);
  expect(mock.calls.filter((call) => call.tag === "auth" && call.effort).map((call) => call.effort)).toEqual(["high", "medium"]);
  expect(run.state).toBe("completed");
  expect(run.text).toContain("SERVED_BY beta/ok-auth medium");
  expect(run.notes).toEqual(["pstack: alpha/http401-a#high -> beta/ok-auth#medium"]);
}, 90_000);

test.concurrent("503: retries the first model, then moves on", async () => {
  const run = await delegate("busy", "alpha/http503-a");
  expect(run.calls).toEqual(["alpha/http503-a", "alpha/http503-a", "alpha/http503-a", "beta/ok-busy"]);
  expect(run.state).toBe("completed");
}, 90_000);

test.concurrent("the sidebar learns the role of a subagent from the call, else from its model", async () => {
  const { parent, child } = await spawn("role", "alpha/ok-a");
  const other = await spawn("no-role", "alpha/parent");
  const named = await spawn("named-role", "role=hillclimb");
  const ask = async () => (await opencode.api("POST", `/api/rpc/opencode2-pstack.status/read?${new URLSearchParams({ "location[directory]": opencode.project })}`, { input: { sessionID: parent, subagents: [child, other.child, named.child] } })).output;
  const { working } = await until("the role", async () => { const now = await ask(); return now.working.length > 1 ? now : undefined; });
  expect(working).toEqual([{ id: child, role: "judgment and prose" }, { id: named.child, role: "hillclimb" }]);
}, 60_000);

test.concurrent("a role without a model: the plugin fills it in, and its backup takes over", async () => {
  const run = await delegate("role-model", "role=hillclimb");
  expect([...new Set(run.calls)]).toEqual(["alpha/tool-http401-a", "beta/ok-tool"]);
  expect(run.state).toBe("completed");
}, 90_000);

test.concurrent("a model that is not the role's: nothing starts, and the agent hears why", async () => {
  const parent = await session("alpha/parent");
  await usePstack(parent.id, "[[wrong-model]] SPAWN pstack:generalPurpose alpha/ok-a role=hillclimb END");
  await wait(parent.id);
  expect(await opencode.api("GET", `/api/session?parentID=${parent.id}`)).toEqual([]);
  expect(mock.calls.filter((call) => call.tag === "wrong-model").at(-1)!.messages).toContain("keepModel: true");
}, 90_000);

test.concurrent("429 with a ten-minute Retry-After: does not wait for it", async () => {
  const run = await delegate("limit", "alpha/http429-long");
  expect(run.calls).toEqual(["alpha/http429-long", "beta/ok-limit"]);
  expect(run.state).toBe("completed");
}, 90_000);

test.concurrent("provider unreachable: moves on", async () => {
  const run = await delegate("network", "down/any");
  expect(run.calls).toEqual(["beta/ok-network"]);
  expect(run.state).toBe("completed");
}, 90_000);

test.concurrent("stream breaks after some text: moves on", async () => {
  const run = await delegate("stream", "alpha/midstream-a");
  expect(run.calls.at(-1)).toBe("beta/ok-stream");
  expect(run.text).toContain("SERVED_BY beta/ok-stream");
}, 90_000);

test.concurrent("four models: reaches the last one within OpenCode's retry limit", async () => {
  const run = await delegate("four", "alpha/http503-1");
  expect([...new Set(run.calls)]).toEqual(["alpha/http503-1", "beta/http503-2", "alpha/http503-3", "beta/ok-last"]);
  expect(run.state).toBe("completed");
}, 90_000);

test.concurrent("every model fails: tries each in order, then reports the failure", async () => {
  const run = await delegate("all", "alpha/http403-a");
  expect(run.calls).toEqual(["alpha/http403-a", "alpha/http401-b", "beta/http400-c"]);
  expect(run.state).toBe("error");
  expect(run.text).toContain("MOCK_400 from beta/http400-c");
  expect(run.notes).toEqual(["pstack: alpha/http401-b -> beta/http400-c", "pstack: alpha/http403-a -> alpha/http401-b"]);
}, 90_000);

test.concurrent("failure after a tool call: the tool does not run again", async () => {
  const run = await delegate("tool", "alpha/tool-http401-a");
  expect(run.calls).toEqual(["alpha/tool-http401-a", "alpha/tool-http401-a", "beta/ok-tool"]);
  expect(run.state).toBe("completed");
  expect(readFileSync(join(sideEffects, "tool"), "utf8")).toBe("ran\n");
}, 90_000);

test.concurrent("first model works: never calls the second", async () => {
  const run = await delegate("works", "alpha/ok-a");
  expect(run.calls).toEqual(["alpha/ok-a"]);
  expect(run.notes).toEqual([]);
}, 90_000);

test.concurrent("content filter: does not shop for a model that answers", async () => {
  const run = await delegate("filter", "alpha/filter-a");
  expect(run.calls).toEqual(["alpha/filter-a"]);
  expect(run.state).toBe("error");
}, 90_000);

test.concurrent("user cancels: never calls the second model", async () => {
  const { child } = await spawn("cancel", "alpha/hang-a");
  await until("the hanging call", async () => refs("cancel").length > 0 || undefined);
  await opencode.api("POST", `/api/session/${child}/interrupt`);
  await wait(child);
  await Bun.sleep(1_000);
  expect(refs("cancel")).toEqual(["alpha/hang-a"]);
  expect((await messages(child)).find((message) => message.type === "idle").outcome).toBe("interrupted");
}, 90_000);

test.concurrent("another plugin switched first: pstack leaves its choice alone", async () => {
  const run = await delegate("steered", "alpha/steered");
  expect(run.calls).toEqual(["alpha/steered", "beta/ok-seat"]);
  expect(run.notes).toEqual([]);
}, 90_000);

test.concurrent("main session: uses the fallback line and stays on the new model", async () => {
  const { id } = await session("alpha/http401-main");
  await usePstack(id, "[[main]] hello");
  await wait(id);
  await opencode.api("POST", `/api/session/${id}/prompt`, { text: "again" });
  await wait(id);
  expect(refs("main")).toEqual(["alpha/http401-main", "beta/ok-main", "beta/ok-main"]);
  expect((await opencode.api("GET", `/api/session/${id}`)).model).toMatchObject({ providerID: "beta", id: "ok-main", variant: "low" });
}, 90_000);

test.concurrent("session without pstack: is left alone", async () => {
  const { id } = await session("alpha/http401-main");
  await opencode.api("POST", `/api/session/${id}/prompt`, { text: "[[plain]] hello" });
  await wait(id);
  expect(refs("plain")).toEqual(["alpha/http401-main"]);
}, 90_000);

test.concurrent("instructions: a comma is a seat, an arrow is a backup, and a typo is reported", async () => {
  const { id } = await session("alpha/parent");
  await usePstack(id, "[[roles]] hello");
  await wait(id);
  const [entry] = await opencode.api("GET", `/api/experimental/session/${id}/instructions/entries`);
  expect(entry.value).toContain("- arena runners: alpha/http429-long (if it fails: beta/ok-limit), beta/ok-seat\n");
  expect(entry.value).toContain("- fallback: beta/ok-main#low");
  expect(entry.value).toContain("arena runners: `beta/ok-seat` has no variant `meduim`");
}, 90_000);
