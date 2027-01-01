// Calls the tools of the user's MCP servers from the plugin, with the sign-in that OpenCode already has, and without a model.
// A plugin cannot call them itself, but the code of an automation can. So each call is an automation that runs once.
import type { Plugin } from "@opencode/plugin";

type Context = Parameters<Parameters<typeof Plugin.define>[0]["setup"]>[0];
export type ToolCall = [tool: string, args: object];
/** Runs the calls one after the other, and gives the answers in the same order. The first failure ends them. */
export type Calls = (server: string, ...calls: ToolCall[]) => Promise<unknown[]>;

/** OpenCode keeps at most 32 KB of what the code returns. In a longer answer, this many characters always fit. */
const PIECE = 9_000;
const WAIT = 60_000;
const sleep = (time: number) => new Promise((resolve) => setTimeout(resolve, time));
const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

const codeOf = (server: string, calls: ToolCall[], from: number) => `const out = [];
try {
${calls.map(([tool, args]) => `  out.push(await tools[${JSON.stringify(server)}].${tool}(${JSON.stringify(args)}));`).join("\n")}
} catch (error) {
  return { state: { problem: String((error && error.message) || error).slice(0, 1000) }, done: true };
}
const text = JSON.stringify(out);
return { state: { total: text.length, piece: text.slice(${from}, ${from + PIECE}) }, done: true };`;

export const createCalls = (ctx: Context, sessionID: string): Calls => {
  type State = { problem?: string; total?: number; piece?: string };
  const { automation } = ctx.experimental;
  async function piece(server: string, calls: ToolCall[], from: number): Promise<State> {
    const { id } = await automation.create({ sessionID, name: `pstack: ${server}`, trigger: { type: "at", at: "in 1 second" }, action: { type: "code", code: codeOf(server, calls, from) } }).catch((error) => {
      const tool = messageOf(error).match(/Unknown Code Mode tool: (\S+)/)?.[1];
      throw new Error(tool ? `OpenCode has no tool \`${tool}\`` : messageOf(error));
    });
    try {
      for (const end = Date.now() + WAIT; Date.now() < end; ) {
        await sleep(300);
        const data = await automation.list({});
        const run = data.find((item) => item.id === id);
        if (run?.status === "active") continue;
        if (!run?.state) throw new Error(`\`${server}\` gave no answer: ${run?.lastOutput ?? "its call went away"}`);
        return run.state as State;
      }
      throw new Error(`\`${server}\` did not answer within a minute. Look if OpenCode asks for a permission`);
    } finally {
      await automation.delete({ automationID: id }).catch(() => {});
    }
  }
  return async (server, ...calls) => {
    const first = await piece(server, calls, 0);
    if (first.problem !== undefined) throw new Error(`\`${server}\` refused a call: ${first.problem}`);
    // Only reads have long answers, so it does no harm that the calls run again for each further piece.
    const starts = Array.from({ length: Math.max(0, Math.ceil(first.total! / PIECE) - 1) }, (_, index) => (index + 1) * PIECE);
    const rest = await Promise.all(starts.map((from) => piece(server, calls, from)));
    return (JSON.parse([first, ...rest].map((state) => state.piece ?? "").join("")) as unknown[]).map(readAnswer);
  };
};

/** The one connected server that fits. A server that still starts gets some time, because noodle mode goes on right after OpenCode starts. */
export async function findServer(ctx: Context, wanted: string | undefined, pattern: RegExp): Promise<string> {
  const what = wanted ? `an MCP server with the name \`${wanted}\`` : `an MCP server whose name fits \`${pattern.source}\``;
  for (let tries = 0; ; tries++) {
    const found = (await ctx.mcp.list()).data.filter(({ name, status }) => status.status !== "disabled" && (wanted ? name === wanted : pattern.test(name)));
    const connected = found.filter(({ status }) => status.status === "connected");
    if (connected.length > 1) throw new Error(`there is more than one: ${connected.map(({ name }) => `\`${name}\``).join(", ")}. Name one with the setting \`server\``);
    if (connected.length) return connected[0].name;
    if (!found.length) throw new Error(`OpenCode has no ${what.slice(3)}. Add one with \`opencode mcp add\``);
    const isStarting = found.some(({ status }) => status.status === "pending");
    if (!isStarting || tries >= 30) throw new Error(`the MCP server \`${found[0].name}\` is not connected (${found[0].status.status}). Sign in with \`opencode mcp auth ${found[0].name}\``);
    await sleep(1_000);
  }
}

/** Servers answer with an object, with JSON as text, or as Linear does, with indented lines. */
function readAnswer(answer: unknown): unknown {
  let value = answer;
  if (typeof answer === "string") {
    try {
      value = JSON.parse(answer);
    } catch {
      value = readIndented(answer);
    }
  }
  const { error, message, reason } = (value ?? {}) as { error?: unknown; message?: unknown; reason?: unknown };
  if (error) throw new Error([error, message, reason].filter((part) => typeof part === "string").join(": ") || JSON.stringify(error));
  return value;
}

/**
 * Reads lines such as `title: Fix: the "login"`, with one space for each level, `-` for an entry of a list, and `|` before a text of several lines.
 * It is no YAML, because the texts are not quoted. A text stays on its line, or further in than its `|`, so nobody can write a field into one.
 */
export function readIndented(text: string): unknown {
  const lines = text.replace(/\s+$/, "").split(/\r?\n/);
  let at = 0;
  const isAt = (depth: number) => at < lines.length && lines[at].startsWith(" ".repeat(depth)) && /\S/.test(lines[at][depth] ?? "");
  const scalar = (value: string) => (/^(\[\]|\{\}|null|true|false|-?(0|[1-9]\d{0,14}))$/.test(value) ? JSON.parse(value) : value);
  function valueOf(rest: string | undefined, depth: number): unknown {
    if (rest && rest !== "|") return scalar(rest);
    if (!rest) return isAt(depth) ? block(depth) : "";
    const start = at;
    while (at < lines.length && (lines[at].startsWith(" ".repeat(depth)) || !lines[at].trim())) at++;
    return lines.slice(start, at).map((line) => line.slice(depth)).join("\n");
  }
  function block(depth: number): unknown {
    const isList = /^-( |$)/.test(lines[at].slice(depth));
    const list: unknown[] = [];
    const fields: Record<string, unknown> = {};
    while (isAt(depth)) {
      const line = lines[at++].slice(depth);
      const [, name, rest] = (isList ? line.match(/^(-)(?: (.*))?$/) : line.match(/^([\w$.-]+):(?: (.*))?$/)) ?? [];
      if (!name) throw new Error(`its answer cannot be read at "${line.slice(0, 80)}"`);
      const value = valueOf(rest, depth + 1);
      if (isList) list.push(value);
      else Object.defineProperty(fields, name, { value, enumerable: true, configurable: true });
    }
    return isList ? list : fields;
  }
  const value = block(0);
  if (at < lines.length) throw new Error(`its answer cannot be read at "${lines[at].slice(0, 80)}"`);
  return value;
}
