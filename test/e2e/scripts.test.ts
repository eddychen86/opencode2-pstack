// Checks the pstack scripts that this package patches.
import { afterAll, expect, test } from "bun:test";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { $ } from "bun";
import { PACKAGE } from "./opencode.ts";

const SKILLS = join(PACKAGE, "vendor/pstack/skills");
const work = mkdtempSync(join(tmpdir(), "opencode2-pstack-scripts-"));
afterAll(async () => {
  await $`chmod -R u+w ${work}`.quiet();
  rmSync(work, { recursive: true, force: true });
});

test("watch-pr runs from a read-only package, and keeps its dependency in the cache", async () => {
  const scripts = join(work, "scripts");
  cpSync(join(SKILLS, "poteto-mode/scripts"), scripts, { recursive: true, filter: (path) => !path.includes("node_modules") });
  await $`chmod -R a-w ${scripts}`;
  const env = { ...process.env, XDG_CACHE_HOME: join(work, "cache") };
  const runs = await Promise.all([1, 2].map(() => $`${process.execPath} ${join(scripts, "watch-pr/watch-pr")} --help`.env(env).nothrow().quiet()));
  for (const run of runs) expect(run.stdout.toString()).toContain("--queued-stack");
  expect(existsSync(join(scripts, "node_modules"))).toBe(false);
  expect(readdirSync(join(work, "cache"))).toContain("opencode2-pstack");
}, 60_000);

/** Runs statechart's TLC lookup with a fake `mise`, where `found` lists what it finds after its install. */
async function findTlc(name: string, found: string[], extra: Record<string, string> = {}) {
  const bin = join(work, name, "mise");
  mkdirSync(dirname(bin), { recursive: true });
  const cases = found.map((command) => `${command}) echo /found/${command}; exit 0;;`).join(" ");
  writeFileSync(bin, `#!/bin/sh\n[ "$1" = install ] && { touch "$0.done"; exit 0; }\n[ -e "$0.done" ] && case "$1" in ${cases} esac\necho "no $1" >&2; exit 1\n`);
  chmodSync(bin, 0o755);
  writeFileSync(join(work, name, "A.tla"), "---- MODULE A ----\nVARIABLE x\nInit == x = 0\nNext == x' = x\n====\n");
  writeFileSync(join(work, name, "A.cfg"), "INIT Init\nNEXT Next\n");
  const script = `import { check } from ${JSON.stringify(join(SKILLS, "statechart/scripts/run.ts"))}; try { console.log(JSON.stringify(await check("A.tla", "A.cfg"))) } catch (error) { console.log(error.message) }`;
  const { TLA2TOOLS, JAVA, ...env } = process.env;
  return $`${process.execPath} -e ${script}`.cwd(join(work, name)).env({ ...env, ...extra, PATH: `${join(work, name)}:${process.env.PATH}` } as Record<string, string>).nothrow().text();
}

test("statechart says when TLC or Java is still missing after the install", async () => {
  expect(await findTlc("no-tlc", ["which"])).toContain("Cannot find TLC after mise install: no where");
  expect(await findTlc("no-java", ["where"])).toContain("Cannot find TLC after mise install: no which");
  expect(await findTlc("own-java", ["where"], { JAVA: "/usr/bin/false" })).not.toContain("Cannot find TLC");
}, 60_000);

test("statechart reads through an abbreviation in a doc string", async () => {
  const { firstSentence } = await import(join(SKILLS, "statechart/scripts/lean/ir.ts"));
  expect(firstSentence("Holds for small inputs, e.g. n < 3. More.")).toBe("Holds for small inputs, e.g. n < 3.");
  expect(firstSentence("Holds. More.")).toBe("Holds.");
});
