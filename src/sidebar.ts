// The pstack box in the sidebar: the preset, the model of each role, and the subagents with the model that each one really uses.
// `tui.ts` loads this file by itself, because it needs `solid-js` and OpenTUI from the terminal.
import type { Plugin } from "@opencode/plugin/tui";
import { createElement, insert, type JSX, setProp } from "@opentui/solid";
import { createSignal, onCleanup } from "solid-js";
import { type Helper, helpersOf, modelLine, seatLines } from "./lines.ts";
import { STATUS, type Status } from "./status.ts";

type Context = Parameters<Plugin.Definition["setup"]>[0];
type Child = JSX.Element | string | (() => unknown) | undefined;

const EVERY = 2_000;
/** The server can still be loading the plugin, so the first failures say nothing. */
const PATIENCE = 3;

function element(tag: "box" | "text", props: Record<string, unknown>, ...children: Child[]): JSX.Element {
  const node = createElement(tag);
  for (const [key, value] of Object.entries(props)) if (value !== undefined) setProp(node, key, value);
  for (const child of children) if (child !== undefined) insert(node, child);
  return node as unknown as JSX.Element;
}
const box = (props: Record<string, unknown>, ...children: Child[]) => element("box", { flexDirection: "column", width: "100%", ...props }, ...children);
const row = (props: Record<string, unknown>, ...children: Child[]) => box({ flexDirection: "row", justifyContent: "space-between", columnGap: 1, ...props }, ...children);
/** One line, cut off at the edge. */
const line = (fg: unknown, text: string, props: Record<string, unknown> = {}) => element("text", { fg, wrapMode: "none", truncate: true, flexShrink: 0, ...props }, text);

export function showSidebar(context: Context, choosePreset: () => unknown) {
  const { client, data, storage, ui } = context;
  const [view, change] = storage.store("sidebar", { initial: { open: true } });

  function render(sessionID: string) {
    const [status, setStatus] = createSignal<Status>();
    const [error, setError] = createSignal("");
    let failures = 0;
    let last = "";
    let isReading = false;
    const read = async () => {
      if (isReading) return;
      isReading = true;
      try {
        const location = data.session.get(sessionID)?.location ?? context.location;
        const next = (await client.rpc(STATUS).read({ sessionID }, { location })) as Status;
        failures = 0;
        setError("");
        // The box is drawn again only when something changed.
        if (JSON.stringify(next) !== last) setStatus(next);
        last = JSON.stringify(next);
      } catch (cause) {
        if (++failures >= PATIENCE) setError(cause instanceof Error ? cause.message : String((cause as { message?: string })?.message ?? cause));
      } finally {
        isReading = false;
      }
    };
    void read();
    const timer = setInterval(read, EVERY);
    onCleanup(() => clearInterval(timer));

    const roles = ({ roles }: Status) =>
      roles.flatMap(({ role, seats }) => [line(context.theme.text.muted, role), ...seatLines(seats).map((text) => line(context.theme.text.base, `  ${text}`))]);

    const helper = ({ id, agent, model, isRunning }: Helper) =>
      box(
        { onMouseUp: () => ui.router.navigate({ type: "session", sessionID: id }) },
        line(isRunning ? context.theme.text.feedback.success.base : context.theme.text.muted, `${isRunning ? "●" : "✓"} ${agent}`),
        line(context.theme.text.base, `  ${model ? modelLine(model) : "session's model"}`),
      );

    function body(): JSX.Element[] {
      const now = status();
      if (error()) return [element("text", { fg: context.theme.text.feedback.error.base }, `No answer from the plugin on the server: ${error()}`)];
      if (!now) return [line(context.theme.text.muted, "Loading")];
      const { preset, standard, source, mode, problems } = now;
      const name = preset ?? (source === "old file" ? "pstack-models.md" : "none, skill defaults");
      const helpers = helpersOf(data.session.family(sessionID).map((id) => data.session.get(id)), sessionID, data.session.status);
      return [
        row(
          { onMouseUp: preset ? () => void choosePreset() : undefined },
          line(context.theme.text.base, `Preset  ${name}${preset && standard !== preset ? ` (default: ${standard})` : ""}`, { flexShrink: 1 }),
          preset ? line(context.theme.text.muted, "▸") : undefined,
        ),
        ...(mode ? [line(context.theme.text.base, `Mode    ${mode}`)] : []),
        ...problems.map((problem) => element("text", { fg: context.theme.text.feedback.warning.base }, `! ${problem}`)),
        ...(helpers.length ? [box({ marginTop: 1 }, line(context.theme.text.base, "Subagents"), ...helpers.map(helper))] : []),
        box({ marginTop: 1 }, line(context.theme.text.base, "Role models"), ...roles(now)),
      ];
    }

    const header = () =>
      row(
        { onMouseUp: () => void change((draft) => void (draft.open = !draft.open)) },
        line(context.theme.text.base, `${view.open ? "▼" : "▶"} pstack`),
        error()
          ? line(context.theme.text.feedback.error.base, "✗ error")
          : status()?.active
            ? line(context.theme.text.feedback.success.base, "● in use")
            : line(context.theme.text.muted, status() ? "○ not used yet" : ""),
      );
    // One function for all rows: `insert` gives a function the whole parent, so a second one would lose rows when it runs again.
    return box({}, () => [header(), ...(view.open ? body() : [])]);
  }

  ui.slot({ append: "sidebar.content", render: ({ sessionID }) => render(sessionID) });
}
