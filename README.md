# opencode2-pstack

[繁體中文](./README.zh-TW.md)

[pstack](https://github.com/cursor/plugins/tree/main/pstack) for OpenCode v2: its skills, subagents, and automations, with a model per role and automatic fallback to a backup model.

This is an unofficial port. It is not made or endorsed by Cursor, by pstack's author, or by OpenCode.

## Install

Needs OpenCode 2.6 or later.

```sh
opencode plugin add github:eddychen86/opencode2-pstack
```

It stays on the version you installed. `opencode plugin update` gets a newer one.

### Add it by hand

Put the same name at the end of `plugins` in `~/.config/opencode/opencode.jsonc`, or in a project's `opencode.jsonc` to use it only there. OpenCode downloads it when it loads the config.

```jsonc
{
  "plugins": ["github:eddychen86/opencode2-pstack"]
}
```

To run it from a local copy instead, clone it, install its dependencies, and use the folder's absolute path as the entry:

```sh
git clone https://github.com/eddychen86/opencode2-pstack.git
cd opencode2-pstack
npm install --omit=dev
```

```jsonc
{
  "plugins": ["/absolute/path/to/opencode2-pstack"]
}
```

If the commands do not show up, run `opencode service restart`. That stops running sessions.

### Start

Type `/poteto-mode` with a task, or `/poteto-help` to ask what fits.

If another plugin registers a skill with the same name, such as `reflect`, keep `opencode2-pstack` last in `plugins`. Do not load it next to another copy of pstack.

## What you get

- Every pstack skill as a command, such as `/poteto-mode`, `/how`, `/arena`, and `/interrogate`, plus `deslop`, `control-ui`, and `control-cli` from cursor-team-kit.
- The subagents `poteto-agent`, `comment-sicko`, `generalPurpose`, and `generalPurpose-readonly`.
- `/loop` and Benny on OpenCode's own automations.
- [An adapter](./docs/adapter.md) that maps Cursor's names to OpenCode's. It joins the instructions only in sessions that use pstack.

Steps that need a Cursor-only feature, such as Bugbot or cloud agents, are skipped with a one-line note.

The plugin lets agents reach its own folder, and any skill folder that holds an identical pstack skill, without a permission prompt. Its own subagents cannot ask you questions, and the read-only one cannot edit files or start subagents. It changes no other permission.

## Models and backups

Run `/setup-pstack`, or write `~/.config/opencode/pstack-models.md` yourself:

```
bug-fix: anthropic/claude-opus-5-5#high -> openai/gpt-6.2-sol#high
arena runners: anthropic/claude-opus-5-5#high -> openai/gpt-6.2-sol#high, google/gemini-4-neon#high
swarm workers: openai/gpt-6.2-sol#medium
fallback: openai/gpt-6.2-sol#medium
```

| Syntax | Meaning |
| --- | --- |
| `provider/model#variant` | A model from `opencode models`, and its reasoning effort |
| `A -> B` | One subagent on `A`, which moves to `B` when calls to `A` fail |
| `A, B` | Two subagents side by side, for the roles that take a list |
| `fallback:` | Backups for pstack sessions whose model starts no chain, such as your main session |
| `inherit-parent` | The model of the session that starts the subagent |

A role you leave out uses pstack's default model when you have it, and the parent's model when you do not.

How a move works:

- A login, quota, or request error moves at once. A rate limit, server error, or lost connection gets up to three tries first, fewer in a long chain.
- The same session goes on from the step that failed, so tools that already ran do not run again.
- The parent session gets a note that names both models and the reason.
- A cancelled run and a content filter refusal never move. Neither does a TLS certificate error, which OpenCode does not hand to plugins.
- When another plugin has already switched the model, such as oh-my-opencode-slim, this one leaves it alone.

## Develop

```sh
bun install
bun run check
```

`check` runs the type check, the unit tests, and the end-to-end tests. Those start a private OpenCode server with fake providers, so they call no real model and leave your config alone. They also pack the plugin and install it from a local registry. Set `OPENCODE_BIN` to test another OpenCode release.

`vendor/` is generated, so do not edit it. To change a pstack file, add a patch to `patches/`. To move to a newer pstack:

```sh
bun scripts/sync-upstream.ts <cursor/plugins checkout> <commit>
```

Tested on macOS with OpenCode 2.6.0 and 2.6.7.

## License

[MIT](./LICENSE). pstack is by Lauren Tan and cursor-team-kit is by Cursor, both under MIT. See [the notices](./THIRD_PARTY_NOTICES.md).
