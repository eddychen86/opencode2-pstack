// What the sidebar asks the server for. Both sides load this file, so it imports nothing at run time.

/** One seat of a role: the models it can run on, in order. A model without `/` is the one of the session that starts the subagent. */
export type Seat = string[];
export type Status = {
  /** False until a pstack command, skill, or agent runs in the session. */
  active: boolean;
  mode?: "coordinator" | "noodle";
  /** Undefined without `opencode2-pstack.jsonc`. */
  preset?: string;
  /** The preset of new sessions. */
  standard?: string;
  /** Where the models come from. */
  source: "preset" | "old file" | "defaults";
  roles: { role: string; seats: Seat[] }[];
  /** The role of each subagent in the question, when it has one. */
  working: { id: string; role: string }[];
  problems: string[];
};
export type Question = { sessionID: string; /** The subagents that run now. */ subagents: string[] };

const text = { type: "string" } as const;
const list = (items: object) => ({ type: "array", items }) as const;
const object = (properties: Record<string, object>, optional: string[] = []) => ({ type: "object", properties, required: Object.keys(properties).filter((key) => !optional.includes(key)) }) as const;

export const STATUS = {
  id: "opencode2-pstack.status",
  methods: {
    read: {
      input: object({ sessionID: text, subagents: list(text) }),
      output: object(
        {
          active: { type: "boolean" },
          mode: { enum: ["coordinator", "noodle"] },
          preset: text,
          standard: text,
          source: { enum: ["preset", "old file", "defaults"] },
          roles: list(object({ role: text, seats: list(list(text)) })),
          working: list(object({ id: text, role: text })),
          problems: list(text),
        },
        ["mode", "preset", "standard"],
      ),
    },
  },
  events: {},
} as const;
