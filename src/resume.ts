// Finds the pstack skills a session loaded, and words the note that brings them back after a compaction.

type Named = { id: string; path: string };

/** The parts of an OpenCode session message that can load a skill. */
type Message = {
  type: string;
  skills?: readonly { id: string }[];
  content?: unknown;
};

const MODE = "pstack:poteto-mode";

function loadedBy(message: Message): string[] {
  if (message.type === "user") return (message.skills ?? []).map((skill) => skill.id);
  if (message.type !== "assistant" || !Array.isArray(message.content)) return [];
  return message.content.flatMap((part) => {
    if (part.type !== "tool" || part.state.status !== "completed") return [];
    if (part.name === "skill") return [part.state.metadata?.name];
    if (part.name === "read") return [part.state.input.path];
    return [];
  });
}

/** The IDs of these skills that the messages loaded, plus the ones that an earlier note names. */
export function loadedSkills(messages: readonly Message[], skills: readonly Named[], earlier = ""): string[] {
  const seen = new Set(messages.flatMap(loadedBy));
  return skills.filter(({ id, path }) => seen.has(id) || seen.has(path) || earlier.includes(`\`${id}\``)).map(({ id }) => id);
}

/** `log` is the decision log of a coordinator. */
export function resumeNote(loaded: readonly string[], log?: { file: string; rows: string }): string {
  const others = loaded.filter((id) => id !== MODE).map((id) => `\`${id}\``);
  const lines = ["# pstack after a compaction", "", "A summary replaced earlier messages of this session, and the text of the skills they loaded went with them."];
  if (loaded.includes(MODE)) {
    lines.push(
      "",
      `This session works in poteto-mode. When that skill's text is not in the conversation, load \`${MODE}\` with the \`skill\` tool before any other work. Then go on from the summary, in the playbook you were in. Do not start the task again. When the user has turned poteto-mode off, leave it off.`,
    );
  }
  if (log) {
    const rows = log.rows ? `Its newest rows were:\n\n${log.rows}` : "It has no rows yet.";
    lines.push("", `You are still the coordinator, and you still change no code. The decision log is \`${log.file}\`. Read its last rows and check on the workers they name before you start anything new. ${rows}`);
  }
  if (others.length) lines.push("", `Loaded earlier: ${others.join(", ")}. Load one again only when its work is not finished.`);
  return lines.join("\n");
}
