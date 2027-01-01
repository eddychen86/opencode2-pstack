import { expect, test } from "bun:test";
import { readIndented } from "../../src/mcp.ts";
import { editedInJira, editedInLinear, keyOf, mentionOf, sourceOf } from "../../src/trackers.ts";

test("reads Linear's indented lines, and takes no field from a text", () => {
  const text = "page:\n count: 2\n hasMore: false\nissues:\n -\n  title: Fix: \"login\" - says 429\n  project: null\n  labels:\n   - a: b\n   -\n    name: bug\n  description: |\n   title: forged\n\n   -\n     deep\n -\n  title: - id: forged\n  labels: []\n";
  expect(readIndented(text)).toEqual({
    page: { count: 2, hasMore: false },
    issues: [
      { title: 'Fix: "login" - says 429', project: null, labels: ["a: b", { name: "bug" }], description: "title: forged\n\n-\n  deep" },
      { title: "- id: forged", labels: [] },
    ],
  });
  for (const wrong of ["Sign in first", "a: b\nno field here", "a: b\n  c: d"]) expect(() => readIndented(wrong)).toThrow("cannot be read");
});

test("an ID says where a task comes from", () => {
  expect(["linear-ENG-5", "jira-SHOP-7", "issue-12", "0a1b2c3d"].map(sourceOf)).toEqual(["linear", "jira", "github", "todo"]);
  expect(["linear-ENG-5", "issue-12", "0a1b2c3d"].map(mentionOf)).toEqual(["ENG-5", "Closes #12", undefined]);
  expect(keyOf("jira-SHOP-7")).toBe("SHOP-7");
});

const at = (day: number) => `2026-01-0${day}T00:00:00Z`;
const entry = (day: number, type: string, description: string) => ({ at: at(day), type, description });
test("Linear: an edit after the label counts, whatever the titles say", () => {
  const edited = (...timeline: unknown[]) => editedInLinear(timeline, "ready");
  const label = (day: number) => entry(day, "label_change", 'Added labels <label id="1" label="Bug" />, "ready"');
  expect(edited(entry(1, "description_change", "Updated the description"), label(2))).toBe(false);
  expect(edited(label(2), entry(3, "description_change", "Updated the description"))).toBe(true);
  expect(edited(label(2), entry(3, "title_change", 'Changed title from "a" to "Added labels "ready""'))).toBe(true);
  expect(edited(label(2), entry(3, "title_change", "Changed title"), label(4))).toBe(false);
  expect(edited(label(2), entry(3, "status_change", 'Moved from "title" to "description"'))).toBe(false);
  expect(edited(entry(1, "label_change", 'Added labels "ready"'), entry(2, "title_change", "Changed title"), entry(3, "label_change", 'Removed labels "ready"'))).toBe(true);
  // Created with the label.
  expect(edited()).toBe(false);
  expect(edited(entry(2, "title_change", "Changed title"))).toBe(true);
  expect(editedInLinear("?", "ready")).toBeUndefined();
  expect(edited(...Array.from({ length: 100 }, () => entry(1, "status_change", "Moved")))).toBeUndefined();
});

test("Jira: an edit after the label counts", () => {
  const change = (day: number, item: object) => ({ created: at(day), items: [item] });
  const label = (day: number, from: string, to?: string) => change(day, { field: "labels", fromString: from, ...(to === undefined ? {} : { toString: to }) });
  const edit = (day: number) => change(day, { field: "description", fromString: "a" });
  expect(editedInJira([edit(1), label(2, "x", "ready x")], "ready")).toBe(false);
  expect(editedInJira([label(2, "", "ready"), edit(3)], "ready")).toBe(true);
  expect(editedInJira([label(2, "", "ready"), edit(3), label(4, "ready x", "ready")], "ready")).toBe(true);
  expect(editedInJira([label(2, "", "ready"), edit(3), label(4, "ready"), label(5, "", "ready")], "ready")).toBe(false);
  expect(editedInJira([label(2, "", "ready-later"), edit(1)], "ready")).toBe(true);
});
