// Checks what happens once a week, which the user has to turn on.
import { expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { $ } from "bun";
import { startMock } from "./mock.ts";
import { createHome, PACKAGE, startOpenCode, until } from "./opencode.ts";

test("once a week, a scout looks at new commits", async () => {
  const out = mkdtempSync(join(tmpdir(), "opencode2-pstack-weekly-"));
  const mock = startMock(out);
  const home = createHome(
    {
      model: "alpha/ok",
      plugins: [PACKAGE],
      providers: { alpha: { env: ["MOCK_KEY"], package: "@opencode/ai/providers/openai-compatible", settings: { baseURL: `${mock.url}/alpha/v1` }, models: { ok: { limit: { context: 200_000, output: 4_000 } } } } },
      permissions: [{ action: "*", resource: "*", effect: "allow" }],
    },
    { "config/opencode/opencode2-pstack.jsonc": '{ "prevention": { "weeklyScan": true } }' },
  );
  const remote = join(home.home, "github.com/o/r.git");
  mkdirSync(remote, { recursive: true });
  await $`git init -q --bare -b main`.cwd(remote).quiet();
  await $`git init -q -b main && git remote add origin ${remote} && git -c user.name=t -c user.email=t@t commit -q --allow-empty -m first && git push -q -u origin main`.cwd(home.project).quiet();
  const looks = async (api: (method: string, path: string) => Promise<any>) => ((await api("GET", "/api/session")) as { title: string }[]).filter(({ title }) => title.startsWith("pstack weekly look"));

  let opencode = await startOpenCode({ ...home, remove: () => {} });
  await until("the weekly look", async () => (await looks(opencode.api)).length || undefined);
  const { messages, tools } = await until("its request", async () => mock.calls.find((call) => call.messages.includes("This is the weekly look")));
  expect(messages).toContain("--since=7.days");
  expect(tools).toContain("pstack_mistake");
  expect(tools).not.toContain("write");
  await opencode.stop();

  // Not again in the same week.
  opencode = await startOpenCode(home);
  await Bun.sleep(7_000);
  expect(await looks(opencode.api)).toHaveLength(1);
  await opencode.stop();
  mock.stop();
  rmSync(out, { recursive: true, force: true });
}, 60_000);

test("once a week, a report goes into a file, and the chat only names the file", async () => {
  const out = mkdtempSync(join(tmpdir(), "opencode2-pstack-report-"));
  const mock = startMock(out);
  const merged = [{ number: 7, url: "https://github.com/o/r/pull/7", title: "feat: seven", body: "", mergedAt: new Date(Date.now() - 3_600_000).toISOString(), mergeCommit: null }];
  const home = createHome(
    {
      model: "alpha/ok",
      plugins: [PACKAGE],
      providers: { alpha: { env: ["MOCK_KEY"], package: "@opencode/ai/providers/openai-compatible", settings: { baseURL: `${mock.url}/alpha/v1` }, models: { ok: { limit: { context: 200_000, output: 4_000 } } } } },
    },
    {
      "config/opencode/opencode2-pstack.jsonc": '{ "report": { "weekly": true } }',
      "merged.json": JSON.stringify(merged),
      "bin/gh": `#!/bin/sh\ncase "$*" in\n  *"--state merged"*) cat "$(dirname "$0")/../merged.json" ;;\n  "repo view"*) echo '{"url":"https://github.com/o/r"}' ;;\n  *) echo '[]' ;;\nesac\n`,
    },
  );
  chmodSync(join(home.home, "bin/gh"), 0o755);
  home.env.PATH = `${join(home.home, "bin")}:${process.env.PATH}`;
  const remote = join(home.home, "github.com/o/r.git");
  mkdirSync(remote, { recursive: true });
  await $`git init -q --bare -b main`.cwd(remote).quiet();
  await $`git init -q -b main && git remote add origin ${remote} && git -c user.name=t -c user.email=t@t commit -q --allow-empty -m first && git push -q -u origin main`.cwd(home.project).quiet();
  const opencode = await startOpenCode(home);
  const folder = join(home.home, "data/opencode2-pstack/o/r/reports");
  const name = await until("the report", async () => { try { return readdirSync(folder)[0]; } catch { return undefined; } });
  expect(readFileSync(join(folder, name), "utf8")).toContain("feat: seven");
  const { id } = await opencode.api("POST", "/api/session", { title: "review", location: { directory: home.project } });
  await opencode.api("POST", `/api/session/${id}/command`, { name: "pstack:review", text: "" });
  const told = ((await opencode.api("GET", `/api/session/${id}/inbox`)) as any[]).map((item) => item.payload.text as string);
  expect(told.at(-1)).toBe(`The weekly report, for the user only: ${join(folder, name)}`);
  await opencode.stop();
  mock.stop();
  rmSync(out, { recursive: true, force: true });
}, 60_000);
