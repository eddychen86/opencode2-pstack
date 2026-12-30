// Runs the parts of docs/ that depend on OpenCode's automations: the loop, Benny's poll, and the wake of make-bot-ui.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startMock } from "./mock.ts";
import { createHome, PACKAGE, startOpenCode, until } from "./opencode.ts";

const out = mkdtempSync(join(tmpdir(), "opencode2-pstack-automations-"));
const slack = join(out, "messages.json");
const mock = startMock(out);
let home: ReturnType<typeof createHome>;
let opencode: Awaited<ReturnType<typeof startOpenCode>>;

beforeAll(async () => {
  const models = { script: { limit: { context: 200_000, output: 4_000 } } };
  home = createHome({
    model: "alpha/script",
    plugins: [PACKAGE],
    providers: { alpha: { env: ["MOCK_KEY"], package: "@opencode/ai/providers/openai-compatible", settings: { baseURL: `${mock.url}/alpha/v1` }, models } },
    permissions: [{ action: "*", resource: "*", effect: "allow" }],
    mcp: { servers: { slack: { type: "local", command: [process.execPath, join(import.meta.dir, "slack-mcp.ts")], environment: { SLACK_MESSAGES: slack } } } },
  });
  opencode = await startOpenCode(home);
}, 60_000);

afterAll(async () => {
  await opencode?.stop();
  mock.stop();
  rmSync(out, { recursive: true, force: true });
});

/** Text that makes the fake model run this code in Code Mode. */
const run = (code: string) => `CODE ${btoa(code)} END`;
const newSession = async (title: string): Promise<string> => (await opencode.api("POST", "/api/session", { title, location: { directory: opencode.project } })).id;
const automation = async (name: string) => ((await opencode.here("/api/experimental/automation")) as any[]).find((item) => item.name === name);
const callsWith = (text: string) => mock.calls.filter((call) => call.messages.includes(text));

/** Runs an automation now, and waits until that run is over. */
async function fire(name: string) {
  const { id, runCount } = await automation(name);
  await opencode.api("POST", `/api/experimental/automation/${id}/run`);
  return until(`${name} run`, async () => {
    const now = await automation(name);
    return !now || (now.runCount > runCount && !now.running) ? { now } : undefined;
  });
}

test("a loop comes back to its session, and ends itself once its check passes", async () => {
  const id = await newSession("loop");
  const end = `const mine = (await tools.automation.list({})).automations.find((item) => item.name === "watch"); await tools.automation.delete({ id: mine.id }); return "ended";`;
  const start = `return await tools.automation.create({ name: "watch", trigger: { type: "every", every: "1 hour" }, action: { type: "prompt", prompt: ${JSON.stringify(`[[tick]] ${run(end)}`)} } });`;
  await opencode.api("POST", `/api/session/${id}/command`, { name: "pstack:loop", text: `1h [[start]] ${run(start)}` });
  const made = await until("the loop", () => automation("watch"));
  expect(made.sessionID).toBe(id);
  await fire("watch");
  await until("the end of the loop", async () => ((await automation("watch")) ? undefined : true));
  expect(JSON.stringify(await opencode.api("GET", `/api/session/${id}/message`))).toContain("[[tick]]");
}, 60_000);

test("Benny's poll starts one triage per report, oldest first, and skips replies and old reports", async () => {
  const message = (ts: string, extra = {}) => ({ channel: "C1", ts, text: `report ${ts}`, ...extra });
  const old = message("100.1");
  writeFileSync(slack, JSON.stringify([old]));
  const block = readFileSync(join(PACKAGE, "docs/benny.md"), "utf8").match(/```js\n([\s\S]*?)```/)![1].replace("SOURCE_CHANNEL_ID", "C1");
  const id = await newSession("benny");
  await opencode.api("POST", `/api/session/${id}/prompt`, { text: `[[benny]] ${run(`return await ${block}`)}` });
  await until("the automation", () => automation("benny-triage"));

  const first = (await fire("benny-triage")).now;
  expect([first.lastOutcome, first.state]).toEqual(["fired", { last: "100.1" }]);

  writeFileSync(slack, JSON.stringify([message("300.1"), message("200.2", { thread_ts: "200.1" }), message("200.1", { thread_ts: "200.1" }), old]));
  const triaged = () => ["100.1", "200.1", "200.2", "300.1"].filter((ts) => callsWith(String.raw`\"ts\":\"${ts}\"`).length);
  for (const [last, seen] of [["200.1", ["200.1"]], ["300.1", ["200.1", "300.1"]], ["300.1", ["200.1", "300.1"]]] as const) {
    expect((await fire("benny-triage")).now.state).toEqual({ last });
    await until(`triage up to ${last}`, async () => triaged().length >= seen.length || undefined);
    expect(triaged()).toEqual([...seen]);
  }
  // Each run follows the triage skill.
  await until("the triage skill", async () => callsWith("source_channel_id").some((call) => call.messages.includes("# Triage issue reports")) || undefined);
}, 60_000);

test("make-bot-ui's local server can wake the session with `opencode run --session`", async () => {
  const id = await newSession("bot");
  const body = `[[wake]] <webhook_event>{"note":"$(touch hacked) \\"quoted\\""}</webhook_event>`;
  const child = Bun.spawn([home.bin, "run", "--server", opencode.url, "--session", id, body], { cwd: opencode.project, env: home.env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const errors = await new Response(child.stderr).text();
  expect([await child.exited, errors]).toEqual([0, errors]);
  const messages: any[] = await opencode.api("GET", `/api/session/${id}/message`);
  expect(messages.find((item) => item.type === "user")?.text).toBe(body);
}, 60_000);
