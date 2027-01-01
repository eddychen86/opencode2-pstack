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
