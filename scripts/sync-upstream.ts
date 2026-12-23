// Rebuilds vendor/ from the cursor/plugins commit in upstream.json, then applies patches/.
// Usage: bun scripts/sync-upstream.ts <cursor/plugins checkout> [new commit]
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { $ } from "bun";

const ROOT = resolve(import.meta.dir, "..");
const MANIFEST = join(ROOT, "upstream.json");
const [checkout, revision] = process.argv.slice(2);
if (!checkout) throw new Error("usage: bun scripts/sync-upstream.ts <cursor/plugins checkout> [new commit]");

const upstream = JSON.parse(readFileSync(MANIFEST, "utf8")) as { commit: string; paths: string[]; exclude: string[] };
const commit = (await $`git -C ${checkout} rev-parse --verify ${`${revision ?? upstream.commit}^{commit}`}`.text()).trim();

// Build outside the repository, so a patch that no longer applies leaves vendor/ as it was.
const work = mkdtempSync(join(tmpdir(), "opencode2-pstack-sync-"));
try {
  await $`git -C ${checkout} archive ${commit} ${upstream.paths} | tar -x -C ${work}`;
  for (const path of upstream.exclude) rmSync(join(work, path), { recursive: true });
  for (const patch of readdirSync(join(ROOT, "patches")).sort()) await $`git apply ${join(ROOT, "patches", patch)}`.cwd(work);
  rmSync(join(ROOT, "vendor"), { recursive: true, force: true });
  cpSync(work, join(ROOT, "vendor"), { recursive: true });
  writeFileSync(MANIFEST, `${JSON.stringify({ ...upstream, commit }, null, 2)}\n`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
console.log(`vendor/ is cursor/plugins at ${commit.slice(0, 12)} plus ${readdirSync(join(ROOT, "patches")).length} patches`);
