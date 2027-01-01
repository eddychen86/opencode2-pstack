// Which role of the models file a subagent works in, and the model that it starts on because of that.
import { isModel } from "./models.ts";
import type { Seat } from "./status.ts";

/** The role on the brief's `Role: <role>` line, when there is such a role. */
export function roleOf(brief: string, roles: readonly string[]): string | undefined {
  const named = brief.match(/^Role:[ \t]*(\S.*?)[ \t]*$/m)?.[1].replace(/^`(.*)`$/, "$1").toLowerCase();
  return roles.find((role) => role === named);
}

/** The role that starts on this model, when only one does. */
export function roleOfModel(model: string | undefined, roles: readonly { role: string; seats: string[][] }[]): string | undefined {
  const found = roles.filter(({ seats }) => seats.some(([first]) => first === model));
  return found.length === 1 ? found[0].role : undefined;
}

type Message = { readonly type: string; readonly content?: unknown };
/** What one `subagent` call says about its model. */
export type Call = { role?: string; model?: string; keepModel: boolean };

/**
 * The `subagent` call with this ID, after the earlier ones that started a subagent, oldest first.
 * OpenCode drops a field that the tool does not know before the hooks see it, so this reads the calls from the session's messages.
 */
export function callsUpTo(messages: readonly Message[], id: string): Call[] {
  const calls: Call[] = [];
  for (const { type, content } of messages) {
    if (type !== "assistant" || !Array.isArray(content)) continue;
    for (const part of content) {
      if (part.type !== "tool" || part.name !== "subagent") continue;
      const { role, model, keepModel, sessionID } = part.state.input ?? {};
      const call = { ...(typeof role === "string" ? { role } : {}), ...(typeof model === "string" && model ? { model } : {}), keepModel: keepModel === true };
      if (part.id === id) return [...calls, call];
      if (part.state.status !== "error" && !sessionID) calls.push(call);
    }
  }
  return [];
}

/**
 * The model that the last of these calls starts on, or undefined for the session's model. All calls are for one role.
 * A call without a model takes the seat with the fewest subagents, so the calls for a panel fill its seats in order.
 * Throws when the call names a model that is not the role's, because only the agent knows if the user wants that.
 */
export function modelFor(role: string, seats: readonly Seat[], calls: readonly Call[]): string | undefined {
  const uses = seats.map(() => 0);
  const heads = seats.map(([first]) => first);
  const least = (indexes: number[]) => indexes.reduce((best, index) => (uses[index] < uses[best] ? index : best));
  const last = calls.at(-1)!;
  if (last.keepModel && last.model) return last.model;
  let chosen = 0;
  for (const call of calls) {
    if (call.keepModel && call.model) continue;
    const model = call.model?.replace(/#default$/, "");
    const same = heads.flatMap((head, index) => (head === model ? [index] : []));
    chosen = least(same.length ? same : heads.map((_, index) => index));
    uses[chosen]++;
    if (call !== last || !model || same.length) continue;
    // A role that runs on the session's model has nothing to copy wrongly.
    if (!heads.every(isModel)) return call.model;
    throw new Error(
      `pstack did not start the subagent: the role \`${role}\` runs on ${heads.map((head) => `\`${head}\``).join(" or ")}, and the call names \`${call.model}\`. Leave \`model\` out, and the plugin fills it in. Only when the user asked for \`${call.model}\`, or a skill needs a model outside the role's list, call again with \`keepModel: true\`.`,
    );
  }
  return isModel(heads[chosen]) ? heads[chosen] : undefined;
}

export const NO_ROLE = "none";

/** The input of the `subagent` tool with the fields for the role. */
export function withRole(input: Record<string, unknown>, roles: readonly string[]): Record<string, unknown> {
  const { properties, required } = input as { properties?: Record<string, object>; required?: string[] };
  const role = {
    type: "string",
    enum: [...roles, NO_ROLE],
    description: `The pstack role that this subagent works in, from the role list in your instructions. The plugin starts it on the role's model and effort. \`${NO_ROLE}\` when no role fits.`,
  };
  const model = {
    ...properties?.model,
    description:
      "Leave it out when `role` names a role, because the plugin fills in the role's model and effort. Pass `provider/model#variant` only to pick one entry of a role with several models, for the role `none`, or together with `keepModel`.",
  };
  const keepModel = {
    type: "boolean",
    description: "True only when `model` is not the role's: the user asked for this model or effort for this task, or a skill needs one outside the role's list. Say which in your reply.",
  };
  return { ...input, properties: { ...properties, model, role, keepModel }, required: [...(required ?? []), "role"] };
}
