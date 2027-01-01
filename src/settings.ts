// Reads the `gate` settings. The user's file and the project's file have the same shape, and the project's values win.
import { type ParseError, parse, printParseErrorCode } from "jsonc-parser";
import { SENSITIVE } from "./boundaries.ts";

const MODES = ["block", "warn", "off"] as const;
const CHOICES = { merge: MODES, onePrPerBug: MODES, uiDriver: ["playwright", "browse"] } as const;
export type Mode = (typeof MODES)[number];
export type Gate = { merge: Mode; onePrPerBug: Mode; uiDriver: "playwright" | "browse"; /** How often the checks of one commit may run again. */ ciReruns: number; sensitivePaths: string[] };
/** Only the user's own file, with `isUser`, can take away a built-in path. */
export type Layer = { name: string; text?: string; isUser?: boolean };

/** The file that a project can commit. */
export const PROJECT_FILE = ".opencode/opencode2-pstack.jsonc";

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** Adds to the list. An entry that starts with `!` takes a built-in one away. */
function addPaths(gate: Gate, value: unknown, isUser = false): string[] {
  if (!Array.isArray(value) || value.some((entry) => typeof entry !== "string" || !entry.replace("!", "").trim())) return ["is not a list of path parts"];
  return (value as string[]).flatMap((entry) => {
    if (!entry.startsWith("!")) gate.sensitivePaths.push(entry);
    else if (!isUser) return [`cannot take away \`${entry.slice(1)}\`, because only the user's own file can`];
    else if (!(SENSITIVE as readonly string[]).includes(entry.slice(1))) return [`has no built-in entry \`${entry.slice(1)}\` to take away`];
    else gate.sensitivePaths = gate.sensitivePaths.filter((path) => path !== entry.slice(1));
    return [];
  });
}

/** Later layers win, and lists add up. A value that cannot be read is a problem, and leaves the setting as it was. */
export function readGate(layers: readonly Layer[]): { gate: Gate; problems: string[] } {
  const gate: Gate = { merge: "block", onePrPerBug: "block", uiDriver: "playwright", ciReruns: 1, sensitivePaths: [...SENSITIVE] };
  const problems: string[] = [];
  for (const { name, text, isUser } of layers) {
    if (text === undefined) continue;
    const errors: ParseError[] = [];
    const root: unknown = parse(text, errors, { allowTrailingComma: true });
    if (errors.length || !isObject(root)) {
      const line = text.slice(0, errors[0]?.offset ?? 0).split("\n").length;
      problems.push(`${name} cannot be read (${errors.length ? `${printParseErrorCode(errors[0].error)} on line ${line}` : "it is not an object"}).`);
      continue;
    }
    if (root.gate === undefined) continue;
    if (!isObject(root.gate)) {
      problems.push(`${name}: \`gate\` is not an object.`);
      continue;
    }
    for (const [key, value] of Object.entries(root.gate)) {
      if (key === "sensitivePaths") {
        problems.push(...addPaths(gate, value, isUser).map((problem) => `${name}: \`gate.sensitivePaths\` ${problem}.`));
        continue;
      }
      if (key === "ciReruns") {
        if (Number.isInteger(value) && (value as number) >= 0) gate.ciReruns = value as number;
        else problems.push(`${name}: \`gate.ciReruns\` is ${JSON.stringify(value)}, not a whole number.`);
        continue;
      }
      const choices: readonly unknown[] | undefined = CHOICES[key as keyof typeof CHOICES];
      if (!choices) problems.push(`${name}: \`gate.${key}\` is not a setting.`);
      else if (!choices.includes(value)) problems.push(`${name}: \`gate.${key}\` is ${JSON.stringify(value)}, not ${choices.map((choice) => JSON.stringify(choice)).join(" or ")}.`);
      else Object.assign(gate, { [key]: value });
    }
  }
  return { gate, problems };
}
