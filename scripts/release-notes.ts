// Prints the CHANGELOG.md section of a version. The release workflow publishes it. Usage: bun scripts/release-notes.ts 0.3.0
import { readFileSync } from "node:fs";
import { join } from "node:path";

export function releaseNotes(changelog: string, version: string): string {
  const section = changelog.split(/^## /m).find((part) => part.split(/\s/)[0] === version);
  const notes = section?.split("\n").slice(1).join("\n").trim();
  if (!notes) throw new Error(`CHANGELOG.md has no notes for ${version}`);
  return notes;
}

if (import.meta.main) {
  const root = join(import.meta.dir, "..");
  const version = (process.argv[2] ?? "").replace(/^v/, "");
  const packaged = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version;
  if (version !== packaged) throw new Error(`The tag says ${version}, and package.json says ${packaged}`);
  console.log(releaseNotes(readFileSync(join(root, "CHANGELOG.md"), "utf8"), version));
}
