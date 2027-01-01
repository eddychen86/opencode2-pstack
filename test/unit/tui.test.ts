import { expect, test } from "bun:test";
import plugin from "../../src/tui.ts";

/** Runs the terminal's command against a fake terminal, and lists what it did. */
async function run(route: object, input?: string) {
  const did: string[] = [];
  let layer: any;
  const location = { directory: "/p" };
  await plugin.setup({
    client: { session: { command: async ({ name, text }: any) => did.push(`${name} "${text}"`) } },
    data: { session: { get: () => ({ location }), form: { invalidate: (_: string, at: unknown) => did.push(`invalidate ${at === location}`), sync: async (_: string, at: unknown) => did.push(`sync ${at === location}`) } } },
    keymap: { layer: (make: () => unknown) => (layer = make()) },
    storage: { store: (_: string, { initial }: any) => [initial, async () => {}] },
    ui: { slot: () => () => {}, router: { current: () => route }, toast: { show: ({ message }: any) => did.push(message) } },
  } as any);
  await layer.commands[0].run(input);
  return did;
}

test("the terminal drops its old list of forms before it reads the new one", async () => {
  expect(await run({ type: "session", sessionID: "s" }, " cheap ")).toEqual(['pstack:preset "cheap"', "invalidate true", "sync true"]);
});

test("the home screen has no session to set", async () => {
  expect(await run({ type: "home" })).toEqual([expect.stringContaining("Open a session first")]);
});
