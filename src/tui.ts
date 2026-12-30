// Types only: at run time this package would need `solid-js`, which is not there in every setup.
import type { Plugin } from "@opencode/plugin/tui";

const COMMAND = "pstack:preset";

// The terminal ignores a form that a server plugin creates, because its event names no folder, so this runs the server's command and then loads the form.
export default {
  id: "opencode2-pstack",
  setup({ client, data, keymap, ui }) {
    keymap.layer(() => ({
      commands: [
        {
          id: "opencode2-pstack.preset",
          title: "pstack: choose this session's preset",
          group: "pstack",
          palette: true,
          slash: { name: COMMAND, arguments: true },
          run: async (input = "") => {
            const route = ui.router.current();
            if (route.type !== "session") return ui.toast.show({ message: "Open a session first. A preset belongs to one session.", variant: "warning" });
            const { sessionID } = route;
            try {
              await client.session.command({ sessionID, name: COMMAND, text: input.trim() });
              const location = data.session.get(sessionID)?.location;
              // Without this, `sync` can answer from the list it read before the form existed.
              data.session.form.invalidate(sessionID, location);
              await data.session.form.sync(sessionID, location);
            } catch (error) {
              ui.toast.show({ message: `pstack: ${error instanceof Error ? error.message : error}`, variant: "error" });
            }
          },
        },
      ],
    }));
  },
} satisfies Plugin.Definition;
