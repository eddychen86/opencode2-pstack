// Reads the `gate` settings. The user's file and the project's file have the same shape, and the project's values win.
import { type ParseError, parse, printParseErrorCode } from "jsonc-parser";

const CHOICES = { merge: ["block", "warn", "off"], uiDriver: ["playwright", "browse"] } as const;
export type Gate = { merge: "block" | "warn" | "off"; uiDriver: "playwright" | "browse" };
export type Layer = { name: string; text?: string };

/** The file that a project can commit. */
export const PROJECT_FILE = ".opencode/opencode2-pstack.jsonc";

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** Later layers win. A value that cannot be read is a problem, and leaves the setting as it was. */
export function readGate(layers: readonly Layer[]): { gate: Gate; problems: string[] } {
  const gate: Gate = { merge: "block", uiDriver: "playwright" };
  const problems: string[] = [];
  for (const { name, text } of layers) {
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
      const choices: readonly unknown[] | undefined = CHOICES[key as keyof typeof CHOICES];
      if (!choices) problems.push(`${name}: \`gate.${key}\` is not a setting.`);
      else if (!choices.includes(value)) problems.push(`${name}: \`gate.${key}\` is ${JSON.stringify(value)}, not ${choices.map((choice) => JSON.stringify(choice)).join(" or ")}.`);
      else Object.assign(gate, { [key]: value });
    }
  }
  return { gate, problems };
}
