// Which role of the models file a subagent works in. Only the sidebar uses it.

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

/** The `role` of one `subagent` call. OpenCode drops a field that the tool does not know before the hooks see it, so this reads the call from the session's messages. */
export function roleOfCall(messages: readonly { type: string; content?: unknown }[], id: string): string | undefined {
  for (const { type, content } of messages.toReversed()) {
    if (type !== "assistant" || !Array.isArray(content)) continue;
    const call = content.find((part) => part.type === "tool" && part.id === id);
    if (call) return typeof call.state.input?.role === "string" ? call.state.input.role : undefined;
  }
}

export const NO_ROLE = "none";

/** The input of the `subagent` tool with a field for the role. */
export function withRole(input: Record<string, unknown>, roles: readonly string[]): Record<string, unknown> {
  const role = {
    type: "string",
    enum: [...roles, NO_ROLE],
    description: `The pstack role that this subagent works in, from the role list in your instructions. Pass the model that the list gives for the role as \`model\`, unless it says inherit-parent. \`${NO_ROLE}\` when no role fits.`,
  };
  const { properties, required } = input as { properties?: object; required?: string[] };
  return { ...input, properties: { ...properties, role }, required: [...(required ?? []), "role"] };
}
