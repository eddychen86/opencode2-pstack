import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { releaseNotes } from "../../scripts/release-notes.ts";

const read = (file: string) => readFileSync(join(import.meta.dir, "../..", file), "utf8");

test("takes the notes of one version", () => {
  const text = "# Changelog\n\n## Unreleased\n\n- c\n\n## 0.10.0 - 2027-01-02\n\n### Added\n\n- b\n\n## 0.1.0 - 2027-01-01\n\n- a\n";
  expect(releaseNotes(text, "0.10.0")).toBe("### Added\n\n- b");
  expect(releaseNotes(text, "0.1.0")).toBe("- a");
  expect(() => releaseNotes(text, "0.2.0")).toThrow("no notes for 0.2.0");
  expect(() => releaseNotes("## 0.2.0\n\n## 0.1.0\n\n- a\n", "0.2.0")).toThrow("no notes");
});

test("the version in package.json has notes", () => {
  expect(releaseNotes(read("CHANGELOG.md"), JSON.parse(read("package.json")).version)).not.toBe("");
});
