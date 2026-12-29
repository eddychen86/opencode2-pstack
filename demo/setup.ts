// Copies the demo shop into a Git repository of its own, set up to run this checkout of the plugin.
import { cpSync, existsSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { $ } from "bun";

const target = resolve(process.argv[2] ?? join(import.meta.dir, "../../pstack-demo-shop"));
if (existsSync(target)) {
  console.error(`${target} already exists. Give another folder: bun demo/setup.ts <folder>`);
  process.exit(1);
}
cpSync(join(import.meta.dir, "shop"), target, { recursive: true });
// An absolute path, so that a worktree of the demo finds the plugin too.
const plugins = ["-oh-my-opencode-slim", "-opencode2-pstack", join(import.meta.dir, "local-pstack")];
writeFileSync(join(target, "opencode.json"), `${JSON.stringify({ $schema: "https://opencode.ai/config.json", plugins }, null, 2)}\n`);
await $`git init -q -b main && git add -A && git -c user.name=demo -c user.email=demo@example.invalid commit -qm "Demo project"`.cwd(target);
console.log(`Ready: cd ${target} && opencode`);
