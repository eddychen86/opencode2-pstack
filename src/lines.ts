// The texts of the sidebar. They are short, because the sidebar is about 38 columns wide.
import type { Seat } from "./status.ts";

type Model = { readonly providerID: string; readonly id: string; readonly variant?: string };
type Session = { readonly id: string; readonly agent?: string; readonly model?: Model; readonly time: { readonly created: number } };
export type Helper = { id: string; agent: string; model?: string; isRunning: boolean };

/** A seat without a model of its own. */
export const OWN_MODEL = "session's model";
/** Finished subagents stay visible, so that a short one can still be checked. */
const FINISHED = 5;

/** `anthropic/claude-opus-5-5#high` as `claude-opus-5-5 high`. */
export const modelLine = (ref: string) => ref.slice(ref.indexOf("/") + 1).replace("#", " ");

/** The first model of a seat, and how many backups it has. */
export function seatLine([first, ...backups]: Seat): string {
  const name = first.includes("/") ? modelLine(first) : OWN_MODEL;
  return backups.length ? `${name} +${backups.length} backup${backups.length > 1 ? "s" : ""}` : name;
}

/** One line per seat, and one for all seats that are the same. */
export function seatLines(seats: readonly Seat[]): string[] {
  const counts = new Map<string, number>();
  for (const seat of seats) counts.set(seatLine(seat), (counts.get(seatLine(seat)) ?? 0) + 1);
  return [...counts].map(([line, count]) => (count > 1 ? `${line} ×${count}` : line));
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
