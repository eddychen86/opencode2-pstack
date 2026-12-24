// Stands in for another plugin that has a command of the same name as pstack's.
import { Plugin } from "@opencode/plugin";

export default Plugin.define({
  id: "clash",
  async setup(ctx) {
    await ctx.command.transform((editor) => editor.add({ name: "loop", description: "Another plugin's loop.", execute: async () => {} }));
  },
});
