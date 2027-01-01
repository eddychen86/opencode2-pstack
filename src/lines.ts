// The texts of the sidebar. They are short, because the sidebar is about 38 columns wide.
import type { Seat } from "./status.ts";

type Model = { readonly providerID: string; readonly id: string; readonly variant?: string };
type Session = { readonly id: string; readonly title?: string; readonly agent?: string; readonly model?: Model; readonly time: { readonly created: number } };
/** A subagent that runs now. */
export type Task = { id: string; title: string; agent: string; model?: string };
export type Line = { model: string; effort: string; backups: string };

/** The model that a task is on, such as `claude-opus-5-5` for `anthropic/claude-opus-5-5#high`, its effort, and the backups that its seat has left. */
export function modelLine(ref = "", seats: readonly Seat[] = []): Line {
  const [model, effort = ""] = ref.includes("/") ? ref.slice(ref.indexOf("/") + 1).split("#") : ["session's model"];
  const seat = seats.find((seat) => seat.includes(ref));
  const left = seat ? seat.length - 1 - seat.indexOf(ref) : 0;
  return { model, effort, backups: left ? `+${left} backup${left > 1 ? "s" : ""}` : "" };
}

/** The subagents below `sessionID` that run now, the oldest first, each with the model that its session is on. */
export const tasksOf = (sessions: readonly (Session | undefined)[], sessionID: string, statusOf: (sessionID: string) => "idle" | "running"): Task[] =>
  sessions
    .filter((session) => session !== undefined)
    .filter(({ id }) => id !== sessionID && statusOf(id) === "running")
    .sort((a, b) => a.time.created - b.time.created)
    .map(({ id, title, agent = "subagent", model }) => ({
      id,
      title: title || "Untitled task",
      agent: agent.replace(/^pstack:/, ""),
      ...(model ? { model: `${model.providerID}/${model.id}${model.variant && model.variant !== "default" ? `#${model.variant}` : ""}` } : {}),
    }));
