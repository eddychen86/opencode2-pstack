// The record of repeated mistakes in a project: a table of tab-separated values that only grows. Every state is worked out from its rows.
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { cell } from "./log.ts";

const COLUMNS = ["ts", "mistake", "event", "source", "place", "text", "wrong", "right"] as const;
/** `bug`: one that was fixed or corrected. `place`: another place with the same mistake. The rest is about the guard. */
export type Kind = "bug" | "place" | "guard-started" | "guard-merged" | "guard-rejected" | "guard-dropped";
export type Entry = { mistake: string; event: Kind; /** The pull request, the branch, or the session. */ source: string; place?: string; text?: string; wrong?: string; right?: string };
export type Mistake = { name: string; wrong: string; right: string; /** How often it was seen since the last guard. */ count: number; places: { place: string; text: string }[]; /** The newest fix. */ source: string; guard?: Kind };

export function addEntries(file: string, entries: readonly Entry[]): void {
  mkdirSync(dirname(file), { recursive: true });
  if (!existsSync(file)) appendFileSync(file, `${COLUMNS.join("\t")}\n`);
  const ts = new Date().toISOString();
  appendFileSync(file, entries.map((entry) => `${COLUMNS.map((column) => cell(column === "ts" ? ts : (entry[column] ?? ""))).join("\t")}\n`).join(""));
}

export function readMistakes(file: string): Map<string, Mistake> {
  const found = new Map<string, Mistake>();
  const rows = existsSync(file) ? readFileSync(file, "utf8").trimEnd().split("\n").slice(1) : [];
  const seen = new Set<string>();
  for (const row of rows) {
    const [, name, event, source, place, text, wrong, right] = row.split("\t");
    const mistake = found.get(name) ?? { name, wrong, right, count: 0, places: [], source };
    found.set(name, mistake);
    if (event === "bug" || event === "place") {
      // The same line that a second search finds is not a second mistake.
      const key = [name, event, ...(event === "bug" ? [source] : [place.replace(/:\d+$/, ""), text])].join("\t");
      if (event === "bug") mistake.source = source;
      if (seen.has(key)) continue;
      seen.add(key);
      mistake.count++;
      if (event === "place") mistake.places.push({ place, text });
      // After a merged guard, the next sighting counts from the start.
      if (mistake.guard === "guard-merged") mistake.guard = undefined;
    } else {
      mistake.guard = event as Kind;
      if (event === "guard-merged") Object.assign(mistake, { count: 0, places: [] });
    }
  }
  return found;
}

/** Twice makes a class, and a guard that the user turned down is not proposed again. */
export const needsGuard = ({ count, guard }: Mistake) => count >= 2 && guard !== "guard-started" && guard !== "guard-rejected";

export const REPORT = {
  type: "object",
  additionalProperties: false,
  required: ["name", "wrong", "right", "places"],
  properties: {
    name: { type: "string", pattern: "^[a-z0-9]+(-[a-z0-9]+)*$", description: "Names the kind of mistake, such as `strict-limit`. Use the name on the list when it is one of those." },
    wrong: { type: "string", minLength: 1, description: "The wrong way to write it, in one line of code or words." },
    right: { type: "string", minLength: 1, description: "The right way to write it, in one line." },
    places: {
      type: "array",
      description: "Every other place that has the same mistake and that you read and confirmed. Leave out the one that was just fixed. An empty list is a good answer.",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["file", "line"],
        properties: { file: { type: "string", description: "From the root of the repository." }, line: { type: "integer", minimum: 1 } },
      },
    },
  },
};
export type Report = { name: string; wrong: string; right: string; places: { file: string; line: number }[] };
