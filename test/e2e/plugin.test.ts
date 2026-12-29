// Checks the package the way a user gets it: packed, served by a private npm registry, and installed with `opencode plugin add`.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { $ } from "bun";
import { startMock } from "./mock.ts";
import { createHome, PACKAGE, startOpenCode, until } from "./opencode.ts";

const manifest = JSON.parse(readFileSync(join(PACKAGE, "package.json"), "utf8"));
const folders = ["pstack/skills", "pstack/automations/benny/skills", "cursor-team-kit/skills"];
const skills = folders.flatMap((folder) => readdirSync(join(PACKAGE, "vendor", folder))).filter((id) => !id.startsWith("."));
const out = mkdtempSync(join(tmpdir(), "opencode2-pstack-pack-"));
const mock = startMock(out);
let registry: ReturnType<typeof Bun.serve>;
let opencode: Awaited<ReturnType<typeof startOpenCode>>;

/** Serves this package, and sends every other request to the public registry. */
async function startRegistry() {
  const tarball = (await $`npm pack --ignore-scripts --silent --pack-destination ${out}`.cwd(PACKAGE).text()).trim();
  const bytes = await Bun.file(join(out, tarball)).arrayBuffer();
  const integrity = `sha512-${new Bun.CryptoHasher("sha512").update(bytes).digest("base64")}`;
  return Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    idleTimeout: 60,
    fetch(request) {
      const { pathname, origin, search } = new URL(request.url);
      if (pathname === `/${tarball}`) return new Response(bytes);
      if (pathname !== `/${manifest.name}`) return Response.redirect(`https://registry.npmjs.org${pathname}${search}`, 302);
      const version = { ...manifest, dist: { tarball: `${origin}/${tarball}`, integrity } };
      return Response.json({ name: manifest.name, "dist-tags": { latest: manifest.version }, versions: { [manifest.version]: version } });
    },
  });
}

beforeAll(async () => {
  registry = await startRegistry();
  const home = createHome(
    {
      model: "alpha/ok-a",
      providers: {
        alpha: {
          env: ["MOCK_KEY"],
          package: "@opencode/ai/providers/openai-compatible",
          settings: { baseURL: `${mock.url}/alpha/v1` },
          models: { "ok-a": { limit: { context: 200_000, output: 4_000 } } },
        },
      },
    },
    { ".npmrc": `registry=http://127.0.0.1:${registry.port}/\n` },
  );
  await $`${home.bin} plugin add ${manifest.name}@latest`.cwd(home.project).env(home.env).quiet();
  opencode = await startOpenCode(home);
}, 120_000);

afterAll(async () => {
  await opencode?.stop();
  registry?.stop(true);
  mock.stop();
  rmSync(out, { recursive: true, force: true });
});

test("installs from a registry and loads under its own ID", async () => {
  const plugin = await until("the plugin", async () => (await opencode.here("/api/plugin")).find((item: any) => item.id === manifest.name));
  expect(JSON.stringify(plugin)).toContain(manifest.version);
  expect(opencode.log()).toContain(join("node_modules", manifest.name, "src/index.ts"));
}, 60_000);

test("registers every skill as a command and the agents as subagents", async () => {
  const commands = (await opencode.here("/api/command")).map((item: any) => item.name);
  expect([...skills, "loop", "preset"].filter((name) => !commands.includes(`pstack:${name}`))).toEqual([]);
  expect([...skills, "loop", "preset"].filter((name) => commands.includes(name))).toEqual([]);
  const agents = (await opencode.here("/api/agent")).filter((item: any) => item.mode === "subagent").map((item: any) => item.id);
  const own = ["poteto-agent", "comment-sicko", "generalPurpose", "generalPurpose-readonly"];
  expect(own.filter((id) => !agents.includes(`pstack:${id}`))).toEqual([]);
  expect(own.filter((id) => agents.includes(id))).toEqual([]);
}, 60_000);

test.each(skills)("/pstack:%s loads its skill and the adapter", async (name) => {
  const { id } = await opencode.api("POST", "/api/session", { title: name, location: { directory: opencode.project } });
  await opencode.api("POST", `/api/session/${id}/command`, { name: `pstack:${name}`, text: "hello" });
  await opencode.api("POST", `/api/experimental/session/${id}/wait`);
  const messages = await opencode.api("GET", `/api/session/${id}/message`);
  expect(messages.find((message: any) => message.type === "user").skills.map((skill: any) => skill.id)).toEqual([`pstack:${name}`]);
  const [entry] = await opencode.api("GET", `/api/experimental/session/${id}/instructions/entries`);
  expect(entry.value).toStartWith("# pstack in OpenCode");
  expect(entry.value).toContain(join("node_modules", manifest.name, "vendor/pstack"));
}, 30_000);

test("the installed package has every file, and its scripts can run", async () => {
  const installed = opencode.log().match(/entrypoint=file:\/\/(\S+)\/src\/index\.ts/)![1];
  const files = async (dir: string) => (await $`find . -type f ! -name .DS_Store`.cwd(dir).text()).trim().split("\n").sort();
  expect(await files(join(installed, "vendor"))).toEqual(await files(join(PACKAGE, "vendor")));
  const executables = async (dir: string) => (await $`find . -type f -perm -100`.cwd(dir).text()).trim().split("\n").map((path) => basename(path)).sort();
  expect(await executables(join(installed, "vendor"))).toEqual(await executables(join(PACKAGE, "vendor")));
}, 30_000);
