// The pstack box in the sidebar: the preset, the model of each role, and the subagents with the model that each one really uses.
// `tui.ts` loads this file by itself, because it needs `solid-js` and OpenTUI from the terminal.
import type { Plugin } from "@opencode/plugin/tui";
import { createElement, insert, type JSX, setProp } from "@opentui/solid";
import { createSignal, onCleanup } from "solid-js";
import { type Helper, helpersOf, modelLine, OWN_MODEL, seatLines } from "./lines.ts";
import { STATUS, type Status } from "./status.ts";

type Context = Parameters<Plugin.Definition["setup"]>[0];
type Color = Context["theme"]["text"]["base"];
type Child = JSX.Element | string | (() => unknown) | undefined;

const EVERY = 2_000;
const FRAMES = [..."⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏"];
const FRAME_TIME = 100;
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
const line = (fg: Color, text: string | (() => string), props: Record<string, unknown> = {}) => element("text", { fg, wrapMode: "none", truncate: true, flexShrink: 0, ...props }, text);

/** The theme's own colors, so that they fit every theme, light or dark. */
function colorsOf({ categorical }: Context["theme"]): Color[] {
  const colors: Color[] = [];
  for (const { 400: color } of categorical) if (!colors.some((other) => other.equals(color))) colors.push(color);
  return colors;
}
const isDark = ({ r, g, b }: Color) => 0.299 * r + 0.587 * g + 0.114 * b < 0.5;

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

    const [frame, setFrame] = createSignal(0);
    let isBusy = false;
    const spinner = setInterval(() => isBusy && setFrame((now) => (now + 1) % FRAMES.length), FRAME_TIME);
    onCleanup(() => clearInterval(spinner));

    /** The model in the color of its role or agent, and the rest of the line in gray. */
    const modelRow = (color: Color, text: string) => {
      const [model, ...rest] = text === OWN_MODEL || text.startsWith(`${OWN_MODEL} `) ? ["", text] : text.split(" ");
      const gray = rest.length ? line(context.theme.text.muted, rest.join(" ")) : undefined;
      return row({ justifyContent: "flex-start", paddingLeft: 2 }, model ? line(color, model, { flexShrink: 1 }) : undefined, gray);
    };

    const roles = ({ roles }: Status) => {
      const colors = colorsOf(context.theme);
      return roles.flatMap(({ role, seats }, index) => {
        const color = colors[index % colors.length] ?? context.theme.text.base;
        return [line(color, role), ...seatLines(seats).map((text) => modelRow(color, text))];
      });
    };

    const helper = ({ id, agent, model, isRunning }: Helper) => {
      const colors = colorsOf(context.theme);
      // The same agent has the same color in every session.
      const color = colors[[...agent].reduce((sum, letter) => sum + letter.charCodeAt(0), 0) % colors.length] ?? context.theme.text.base;
      const { success } = context.theme.text.feedback;
      return box(
        { onMouseUp: () => ui.router.navigate({ type: "session", sessionID: id }) },
        row({ justifyContent: "flex-start" }, line(success.base, isRunning ? () => FRAMES[frame()] : "✓"), line(color, agent, { flexShrink: 1 })),
        modelRow(color, model ? modelLine(model) : OWN_MODEL),
      );
    };

    function body(): JSX.Element[] {
      const now = status();
      if (error()) return [element("text", { fg: context.theme.text.feedback.error.base }, `No answer from the plugin on the server: ${error()}`)];
      if (!now) return [line(context.theme.text.muted, "Loading")];
      const { preset, standard, source, mode, problems } = now;
      const name = preset ?? (source === "old file" ? "pstack-models.md" : "none, skill defaults");
      const helpers = helpersOf(data.session.family(sessionID).map((id) => data.session.get(id)), sessionID, data.session.status);
      isBusy = helpers.some(({ isRunning }) => isRunning);
      const title = (text: string) => line(context.theme.text.muted, text);
      const field = (label: string, value: string, color: Color) => row({ justifyContent: "flex-start", flexShrink: 1 }, line(context.theme.text.muted, label, { width: 6 }), line(color, value, { flexShrink: 1 }));
      return [
        row(
          { onMouseUp: preset ? () => void choosePreset() : undefined },
          field("Preset", `${name}${preset && standard !== preset ? ` (default: ${standard})` : ""}`, context.theme.text.feedback.info.base),
          preset ? line(context.theme.text.muted, "▸") : undefined,
        ),
        ...(mode ? [field("Mode", mode, context.theme.text.feedback.warning.base)] : []),
        ...problems.map((problem) => element("text", { fg: context.theme.text.feedback.warning.base }, `! ${problem}`)),
        ...(helpers.length ? [box({ marginTop: 1 }, title("Subagents"), ...helpers.map(helper))] : []),
        box({ marginTop: 1 }, title("Role models"), ...roles(now)),
      ];
    }

    const header = () => {
      const { text, background, hue } = context.theme;
      const accent = hue.interactive[200];
      const onAccent = [text.base, background.base].find((color) => color.a > 0 && isDark(color) !== isDark(accent)) ?? text.base;
      return row(
        { onMouseUp: () => void change((draft) => void (draft.open = !draft.open)) },
        row({ justifyContent: "flex-start", width: "auto" }, line(text.base, view.open ? "▼" : "▶"), box({ backgroundColor: accent, paddingLeft: 1, paddingRight: 1, width: "auto" }, line(onAccent, "pstack"))),
        error() ? line(text.feedback.error.base, "✗ error") : status()?.active ? line(text.feedback.success.base, "● in use") : line(text.muted, status() ? "○ not used yet" : ""),
      );
    };
    // One function for all rows: `insert` gives a function the whole parent, so a second one would lose rows when it runs again.
    return box({ border: true, borderStyle: "single", borderColor: context.theme.hue.interactive[200], paddingLeft: 1, paddingRight: 1 }, () => [header(), ...(view.open ? body() : [])]);
  }

  ui.slot({ append: "sidebar.content", render: ({ sessionID }) => render(sessionID) });
}
