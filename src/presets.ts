// Reads opencode2-pstack.jsonc: named presets, each with a model per role.
import { type ParseError, parse, printParseErrorCode } from "jsonc-parser";
import { COORDINATOR_ROLE, FALLBACK } from "./models.ts";

/** Each role's seats, in the `A -> B` form that the rest of the plugin reads. */
export type Roles = Map<string, string[]>;
export type Config = { preset?: string; presets: Map<string, Roles>; problems: string[] };

const EXTENDS = "extends";
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : [value]);

/** One model: `"provider/model#variant"`, or `{ "id": "provider/model", "variant": "high" }`. */
function modelOf(value: unknown): string | undefined {
  if (typeof value === "string") return value.trim() || undefined;
  if (!isObject(value) || typeof value.id !== "string") return;
  return typeof value.variant === "string" ? `${value.id}#${value.variant}` : value.id;
}

/** One seat: a string, or `{ "model": ... }` with one model or a list of backups in order. A `variant` beside `model` is for the models that name none. */
function seatOf(value: unknown): string | undefined {
  const { model = value, variant } = isObject(value) ? value : {};
  const models = listOf(model).map(modelOf).map((ref) => (ref && !ref.includes("#") && typeof variant === "string" ? `${ref}#${variant}` : ref));
  return models.length && models.every((model) => model !== undefined) ? models.join(" -> ") : undefined;
}

/** True for a file that holds other settings and no presets. It says nothing about models. */
export function hasOnlySettings(text: string): boolean {
  const errors: ParseError[] = [];
  const root: unknown = parse(text, errors, { allowTrailingComma: true });
  return !errors.length && isObject(root) && ["gate", "prevention", "noodle", "report"].some((group) => group in root) && !("preset" in root) && !("presets" in root);
}

export function parseConfig(text: string, knownRoles: Iterable<string>): Config {
  const known = new Set([...knownRoles, COORDINATOR_ROLE, FALLBACK]);
  const problems: string[] = [];
  const errors: ParseError[] = [];
  const root: unknown = parse(text, errors, { allowTrailingComma: true });
  if (errors.length || !isObject(root)) {
    const line = text.slice(0, errors[0]?.offset ?? 0).split("\n").length;
    const why = errors.length ? `${printParseErrorCode(errors[0].error)} on line ${line}` : "it is not an object";
    return { presets: new Map(), problems: [`The file cannot be read (${why}), so every role runs on the skill defaults.`] };
  }

  const sources = new Map(Object.entries(isObject(root.presets) ? root.presets : {}));
  const own = new Map<string, Roles>();
  for (const [name, preset] of sources) {
    const roles: Roles = new Map();
    own.set(name, roles);
    if (!isObject(preset)) {
      problems.push(`Preset \`${name}\` is not an object.`);
      continue;
    }
    for (const [role, value] of Object.entries(preset)) {
      if (role === EXTENDS) continue;
      const seats = listOf(value).map(seatOf);
      if (!known.has(role)) problems.push(`Preset \`${name}\` has an unknown role \`${role}\`. The roles: ${[...known].map((item) => `\`${item}\``).join(", ")}.`);
      else if (!seats.length || seats.includes(undefined)) problems.push(`Preset \`${name}\`: the value of \`${role}\` is not a model, so the role is skipped.`);
      else roles.set(role, seats as string[]);
    }
  }

  /** The preset's own roles over those of the preset it extends. */
  function merged(name: string, seen: string[] = []): Roles {
    const source = sources.get(name);
    const base = isObject(source) ? source[EXTENDS] : undefined;
    if (base === undefined) return own.get(name)!;
    if (typeof base !== "string" || !own.has(base) || [...seen, name].includes(base)) {
      if (!seen.length) problems.push(`Preset \`${name}\` cannot extend \`${base}\`: ${typeof base === "string" && own.has(base) ? "the presets extend each other" : "there is no such preset"}.`);
      return own.get(name)!;
    }
    return new Map([...merged(base, [...seen, name]), ...own.get(name)!]);
  }
  const presets = new Map([...own.keys()].map((name) => [name, merged(name)]));

  const first = presets.keys().next().value;
  if (!first) problems.push("The file has no presets, so every role runs on the skill defaults.");
  const wanted = root.preset;
  if (typeof wanted === "string" && presets.has(wanted)) return { preset: wanted, presets, problems };
  if (first && wanted !== undefined) problems.push(`The default preset \`${wanted}\` does not exist, so \`${first}\` is the default.`);
  return { preset: first, presets, problems };
}

/** The preset a session runs on: the one the user chose for it, else the default. */
export function choosePreset(config: Config, chosen?: string): { name?: string; roles: Roles; problems: string[] } {
  const missing = chosen !== undefined && !config.presets.has(chosen);
  const name = missing ? config.preset : (chosen ?? config.preset);
  const problems = missing && name ? [...config.problems, `This session's preset \`${chosen}\` is gone from the file, so it runs on \`${name}\`.`] : config.problems;
  return { name, roles: (name && config.presets.get(name)) || new Map(), problems };
}
