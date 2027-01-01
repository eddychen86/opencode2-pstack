// The texts of the sidebar. They are short, because the sidebar is about 38 columns wide.
import type { Seat } from "./status.ts";

type Model = { readonly providerID: string; readonly id: string; readonly variant?: string };
type Session = { readonly id: string; readonly agent?: string; readonly model?: Model; readonly time: { readonly created: number } };
export type Helper = { id: string; agent: string; model?: string; isRunning: boolean };

/** Finished subagents stay visible, so that a short one can still be checked. */
const FINISHED = 5;

export type Line = { model: string; effort: string; backups: string };

/** `anthropic/claude-opus-5-5#high` as the model `claude-opus-5-5` and the effort `high`. Without a model, or with an alias, it is the session's. */
export function modelLine(ref = ""): Line {
  const [model, effort = ""] = ref.includes("/") ? ref.slice(ref.indexOf("/") + 1).split("#") : ["session's model"];
  return { model, effort, backups: "" };
}

/** One line per seat, and one for all seats that are the same. */
export function seatLines(seats: readonly Seat[]): Line[] {
  const groups = new Map<string, { line: Line; count: number }>();
  for (const [first, ...rest] of seats) {
    const line = { ...modelLine(first), backups: rest.length ? `+${rest.length} backup${rest.length > 1 ? "s" : ""}` : "" };
    const key = JSON.stringify(line);
    groups.set(key, { line, count: (groups.get(key)?.count ?? 0) + 1 });
  }
  return [...groups.values()].map(({ line, count }) => (count > 1 ? { ...line, model: `${line.model} ×${count}` } : line));
}

/** The subagents below `sessionID`, each with the model that its session is on now: the running ones, then the last finished ones. */
export function helpersOf(sessions: readonly (Session | undefined)[], sessionID: string, statusOf: (sessionID: string) => "idle" | "running"): Helper[] {
  const all = sessions
    .filter((session) => session !== undefined && session.id !== sessionID)
    .map((session) => session!)
    .sort((a, b) => b.time.created - a.time.created)
    .map(({ id, agent = "subagent", model }) => ({
      id,
      agent: agent.replace(/^pstack:/, ""),
      ...(model ? { model: `${model.providerID}/${model.id}${model.variant && model.variant !== "default" ? `#${model.variant}` : ""}` } : {}),
      isRunning: statusOf(id) === "running",
    }));
  return [...all.filter(({ isRunning }) => isRunning), ...all.filter(({ isRunning }) => !isRunning).slice(0, FINISHED)];
}
