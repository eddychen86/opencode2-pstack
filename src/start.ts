// Starts a worker without a model that asks for it.
import type { Plugin } from "@opencode/plugin";
import { fromRef } from "./fallback.ts";

type Context = Parameters<Parameters<typeof Plugin.define>[0]["setup"]>[0];
type Options = { parentID?: string; agent: string; /** The role in the models file. */ role: string; title: string; directory: string; text: string; /** Runs before the first model call. */ before?: (sessionID: string) => Promise<unknown> };
export type Start = (options: Options) => Promise<string>;

/** Starts a session of its own, next to the subagents of `parentID`. `modelOf` gives the model for a role, or undefined for the default. */
export const createStart = (ctx: Context, modelOf: (sessionID: string, role: string) => Promise<string | undefined>, noteRole: (sessionID: string, role: string) => Promise<unknown>): Start =>
  async ({ parentID, agent, role, title, directory, text, before }) => {
    const model = parentID ? await modelOf(parentID, role) : undefined;
    const { id } = await ctx.session.create({ ...(parentID ? { parentID } : {}), agent, title, location: { directory }, ...(model ? { model: fromRef(model) } : {}) });
    await noteRole(id, role);
    await before?.(id);
    await ctx.session.prompt({ sessionID: id, text });
    return id;
  };
