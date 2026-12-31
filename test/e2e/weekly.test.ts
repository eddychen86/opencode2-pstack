// Checks the weekly look for repeated mistakes, which the user has to turn on.
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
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
