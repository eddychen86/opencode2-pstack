// Reads the `gate`, `prevention`, `noodle`, and `report` settings. The user's file and the project's file have the same shape, and the project's values win.
import { type ParseError, parse, printParseErrorCode } from "jsonc-parser";
import { SENSITIVE } from "./boundaries.ts";
import { durationOf, SOURCES, type SourceName } from "./tasks.ts";

const MODES = ["block", "warn", "off"] as const;
const CHOICES = { merge: MODES, onePrPerBug: MODES, uiDriver: ["playwright", "browse"], uiRecording: [true, false], bombadil: [true, false], noNewLintViolations: [true, false] } as const;
const PREVENTION = { afterBugFix: ["pr", "record", "off"], weeklyScan: [true, false] } as const;
export type Prevention = { /** What happens after a bug fix passes. */ afterBugFix: "pr" | "record" | "off"; weeklyScan: boolean };
/** Only for the user, so no agent hears of it. */
export type ReportSettings = { weekly: boolean };
/** Times are in milliseconds. */
export type Noodle = { source: SourceName | "auto"; label: string; checkEvery: number; maxParallel: number; maxAwaitingApproval: number; stopAfter: number; linear: Linear; jira: Jira };
/** `server` is the name of the MCP server in OpenCode. Without it, the name of the service finds it. */
export type Linear = { server?: string; /** The key, such as `ENG`. */ team?: string; project?: string };
export type Jira = { server?: string; site?: string; /** The key, such as `SHOP`. */ project?: string; startStatus: string; doneStatus: string };
export type Settings = { gate: Gate; prevention: Prevention; noodle: Noodle; report: ReportSettings; problems: string[] };
export type Mode = (typeof MODES)[number];
export type Gate = { merge: Mode; onePrPerBug: Mode; uiDriver: "playwright" | "browse"; /** Asks for a recording of a user interface. A pass without one says why. */ uiRecording: boolean; /** Also runs Bombadil on a user interface. It only reports. */ bombadil: boolean; /** Refuses a pass when the change adds lint violations. */ noNewLintViolations: boolean; /** How often the checks of one commit may run again. */ ciReruns: number; sensitivePaths: string[] };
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
export function readSettings(layers: readonly Layer[]): Settings {
  const gate: Gate = { merge: "block", onePrPerBug: "block", uiDriver: "playwright", uiRecording: true, bombadil: false, noNewLintViolations: false, ciReruns: 1, sensitivePaths: [...SENSITIVE] };
  const prevention: Prevention = { afterBugFix: "pr", weeklyScan: false };
  const noodle: Noodle = { source: "todo", label: "pstack:ready", checkEvery: 10 * 60_000, maxParallel: 2, maxAwaitingApproval: 5, stopAfter: 8 * 3_600_000, linear: {}, jira: { startStatus: "In Progress", doneStatus: "Done" } };
  const report: ReportSettings = { weekly: false };
  const problems: string[] = [];
  /** The settings under this name, and a problem when they are not an object. */
  const groupIn = (root: Record<string, unknown>, group: string, name: string) => {
    if (root[group] !== undefined && !isObject(root[group])) problems.push(`${name}: \`${group}\` is not an object.`);
    return Object.entries(isObject(root[group]) ? root[group] : {});
  };
  const choose = (target: object, group: string, known: Record<string, readonly unknown[]>, key: string, value: unknown, name: string) => {
    const choices = Object.hasOwn(known, key) ? known[key] : undefined;
    if (!choices) problems.push(`${name}: \`${group}.${key}\` is not a setting.`);
    else if (!choices.includes(value)) problems.push(`${name}: \`${group}.${key}\` is ${JSON.stringify(value)}, not ${choices.map((choice) => JSON.stringify(choice)).join(" or ")}.`);
    else Object.assign(target, { [key]: value });
  };
  for (const { name, text, isUser } of layers) {
    if (text === undefined) continue;
    const errors: ParseError[] = [];
    const root: unknown = parse(text, errors, { allowTrailingComma: true });
    if (errors.length || !isObject(root)) {
      const line = text.slice(0, errors[0]?.offset ?? 0).split("\n").length;
      problems.push(`${name} cannot be read (${errors.length ? `${printParseErrorCode(errors[0].error)} on line ${line}` : "it is not an object"}).`);
      continue;
    }
    for (const [key, value] of groupIn(root, "prevention", name)) choose(prevention, "prevention", PREVENTION, key, value, name);
    for (const [key, value] of groupIn(root, "report", name)) choose(report, "report", { weekly: [true, false] }, key, value, name);
    for (const [key, value] of groupIn(root, "noodle", name)) {
      const shown = `${name}: \`noodle.${key}\` is ${JSON.stringify(value)}, not`;
      if (key === "source" || !Object.hasOwn(noodle, key)) choose(noodle, "noodle", { source: [...SOURCES, "auto"] }, key, value, name);
      else if (key === "linear" || key === "jira") {
        for (const [part, text] of groupIn({ [`noodle.${key}`]: value }, `noodle.${key}`, name)) {
          const known = key === "linear" ? ["server", "team", "project"] : ["server", "site", "project", "startStatus", "doneStatus"];
          const isKey = part === "team" || (key === "jira" && part === "project");
          if (!known.includes(part)) problems.push(`${name}: \`noodle.${key}.${part}\` is not a setting.`);
          else if (typeof text !== "string" || !text.trim() || (isKey && !/^[a-z]\w*$/i.test(text))) problems.push(`${name}: \`noodle.${key}.${part}\` is ${JSON.stringify(text)}, not ${isKey ? `a key, such as \`"ENG"\`` : "a text"}.`);
          else Object.assign(noodle[key], { [part]: text });
        }
      } else if (key === "label") typeof value === "string" && value.trim() ? (noodle.label = value) : problems.push(`${shown} the name of a label.`);
      else if (key === "checkEvery" || key === "stopAfter") {
        const time = typeof value === "string" ? durationOf(value) : undefined;
        if (time && time >= 60_000) noodle[key] = time;
        else problems.push(`${shown} a time of at least one minute, such as \`"10 minutes"\`.`);
      } else if (Number.isInteger(value) && (value as number) > 0) noodle[key as "maxParallel" | "maxAwaitingApproval"] = value as number;
      else problems.push(`${shown} a whole number above zero.`);
    }
    for (const [key, value] of groupIn(root, "gate", name)) {
      if (key === "sensitivePaths") {
        problems.push(...addPaths(gate, value, isUser).map((problem) => `${name}: \`gate.sensitivePaths\` ${problem}.`));
        continue;
      }
      if (key === "ciReruns") {
        if (Number.isInteger(value) && (value as number) >= 0) gate.ciReruns = value as number;
        else problems.push(`${name}: \`gate.ciReruns\` is ${JSON.stringify(value)}, not a whole number.`);
        continue;
      }
      choose(gate, "gate", CHOICES, key, value, name);
    }
  }
  return { gate, prevention, noodle, report, problems };
}
