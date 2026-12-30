// Starts a private OpenCode server. It never touches the background service, the real config, or the real session database.
// OPENCODE_BIN tests another OpenCode release. KEEP=1 keeps the folder, with server.log in it.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

export const PACKAGE = resolve(import.meta.dir, "../..");
const INSTALLED = join(homedir(), ".opencode/bin/opencode");
const BIN = process.env.OPENCODE_BIN ?? (existsSync(INSTALLED) ? INSTALLED : "opencode");

export function createHome(config: object, files: Record<string, string> = {}) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "opencode2-pstack-")));
  const project = join(home, "project");
  const configDir = join(home, "config", "opencode");
  for (const dir of [project, configDir]) mkdirSync(dir, { recursive: true });
  for (const [name, text] of Object.entries({ "config/opencode/opencode.json": JSON.stringify(config), ...files })) {
    mkdirSync(dirname(join(home, name)), { recursive: true });
    writeFileSync(join(home, name), text);
  }
  const env = {
    HOME: home,
    PATH: process.env.PATH!,
    TMPDIR: home,
    OPENCODE_PASSWORD: crypto.randomUUID(),
    OPENCODE_DISABLE_MODELS_FETCH: "true",
    MOCK_KEY: "local-fixture-only",
    ...Object.fromEntries(["CONFIG", "DATA", "CACHE", "STATE"].map((kind) => [`XDG_${kind}_HOME`, join(home, kind.toLowerCase())])),
  };
  return { home, project, env, bin: BIN, remove: () => process.env.KEEP || rmSync(home, { recursive: true, force: true }) };
}

export async function startOpenCode({ home, project, env, remove }: ReturnType<typeof createHome>) {
  const probe = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response() });
  const url = `http://127.0.0.1:${probe.port}`;
  await probe.stop(true);
  const log = join(home, "server.log");
  const server = Bun.spawn([BIN, "serve", "--hostname", "127.0.0.1", "--port", new URL(url).port, "--print-logs"], { cwd: project, env, stdout: Bun.file(log), stderr: Bun.file(log) });

  async function api(method: string, path: string, body?: unknown): Promise<any> {
    const response = await fetch(url + path, {
      method,
      headers: { "content-type": "application/json", authorization: `Basic ${btoa(`opencode:${env.OPENCODE_PASSWORD}`)}` },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${text.slice(0, 400)}`);
    const parsed = text ? JSON.parse(text) : undefined;
    return parsed && typeof parsed === "object" && "data" in parsed ? parsed.data : parsed;
  }

  const here = new URLSearchParams({ "location[directory]": project });
  for (let tries = 0; ; tries++) {
    try {
      await api("GET", `/api/location?${here}`);
      break;
    } catch (error) {
      if (tries > 100) throw new Error(`OpenCode did not start: ${error}\n${readFileSync(log, "utf8").slice(-2000)}`);
      await Bun.sleep(100);
    }
  }
  return {
    api,
    url,
    home,
    project,
    /** GET for the project's location. */
    here: (path: string) => api("GET", `${path}?${here}`),
    log: () => readFileSync(log, "utf8"),
    async stop() {
      server.kill();
      await server.exited;
      remove();
    },
  };
}

export async function until<T>(what: string, check: () => Promise<T | undefined>): Promise<T> {
  for (let tries = 0; tries < 600; tries++) {
    const found = await check();
    if (found) return found;
    await Bun.sleep(100);
  }
  throw new Error(`timed out: ${what}`);
}
