# Models and backups

[繁體中文](../zh-TW/models.md) · [All documentation](../../README.md#documentation)

Run `/pstack:setup-pstack`, or write `~/.config/opencode/opencode2-pstack.jsonc` yourself. It holds one or more presets, each with a model per role:

```jsonc
{
  "preset": "quality", // the default for new sessions
  "presets": {
    "quality": {
      "bug-fix": {
        "model": [
          { "id": "anthropic/claude-opus-5-5", "variant": "high" },
          { "id": "openai/gpt-6.2-sol", "variant": "high" } // takes over when the first one fails
        ]
      },
      "arena runners": [
        { "model": "anthropic/claude-opus-5-5#high" },
        { "model": "google/gemini-4-neon#high" }
      ],
      "fallback": { "model": "openai/gpt-6.2-sol#medium" }
    },
    "cheap": {
      "extends": "quality", // the same, except for the roles below
      "bug-fix": { "model": "openai/gpt-6.2-sol#medium" }
    }
  }
}
```

| Syntax | Meaning |
| --- | --- |
| `{ "id": "provider/model", "variant": "high" }` | A model from `opencode models`, and its reasoning effort. `"provider/model#high"` is the short form |
| `"model": [A, B]` | One subagent on `A`, which moves to `B` when calls to `A` fail |
| `[{ "model": A }, { "model": B }]` | Two subagents side by side, for the roles that take a list |
| `"extends"` | Starts from another preset, and changes only the roles you write |
| `"fallback"` | Backups for pstack sessions whose model starts no chain, such as your main session |
| `"inherit-parent"` | The model of the session that starts the subagent |

The roles are `feature, refactoring`, `bug-fix`, `perf-issue`, `hillclimb`, `judgment and prose`, `arena runners`, `arena cross-judge pool`, `swarm workers`, and `interrogate reviewers`. A role you leave out uses pstack's default model when you have it, and the parent's model when you do not. One more role, `coordinator`, sets the model of [the coordinator](./coordinator.md). Without it, the coordinator keeps the session's model.

## Which model a subagent gets

The agent names the role of each subagent, and the plugin fills in the model and the effort from the preset. So the agent cannot copy them wrongly.

- To use another model for one task, say so in your prompt, such as "use `openai/gpt-6.2-sol` at low effort for this one". The agent then marks the call, and the plugin keeps your choice.
- In a role with a list, each subagent gets the next model of the list. The agent can also pick one from the list, such as a judge from another vendor.
- When the agent names a model that is not the role's and does not mark it as your choice, the subagent does not start. The agent hears which model the role uses, and calls again.
- With `"inherit-parent"`, or when the agent finds no role that fits, the plugin does not fill in a model.

## Choose a preset for this session

`/pstack:preset` opens a menu, and `/pstack:preset cheap` switches directly. Neither calls a model.

- The choice counts for this session only, and stays after a restart. Other sessions and the default do not change.
- It counts for subagents that start after the switch. A subagent that already runs keeps its models and backups.
- It does not change the model of the main session. Choose that in OpenCode as usual.
- The menu needs the terminal UI. In another client, type the name.

A `pstack-models.md` from an earlier version still works until `opencode2-pstack.jsonc` exists. `/pstack:setup-pstack` moves its roles into a preset.

## See it in the sidebar

In the terminal, the sidebar of a session has a `pstack` box. Each role has its own color from your theme. It reads the server every two seconds, and calls no model.

| Line | What it says |
| --- | --- |
| `● in use` | pstack's instructions are in this session. `○ not used yet` means that no pstack command, skill, or agent has run in it. `✗ error` means that the plugin does not answer on the server, with the reason below |
| `Preset` | The preset of this session, and the default when that is another one. Click it to choose another |
| `Mode` | Shown only for a coordinator, or while noodle mode runs in the project |
| `!` | A problem in the models file, such as a model or variant that you do not have |
| `Roles` | Every role of the preset by name. While subagents work in a role, its tasks stand below it: what each one does, and the model and effort that it uses now. After a move to a backup, that is the backup. `+1 backup` counts the backups that are left. Click a task to open its session |

In a pstack session, the agent names the role in each `subagent` call, and the box takes it from there. When a call names none, it takes the only role that starts on the same model. When there is no such role, the task stands under the name of its agent, after the roles.

Click the title to fold the box. OpenCode hides the sidebar in a narrow terminal, and in the session of a subagent.

## How a move to a backup works

[The flowchart](./how-it-works.md#when-a-model-fails) shows each decision.

- Pick a backup from another provider. Models of one provider can share a quota, and then the backup fails too.
- A login, quota, or request error moves at once. A rate limit, server error, or lost connection gets up to three tries first, fewer in a long chain.
- The same session goes on from the step that failed, so tools that already ran do not run again.
- The parent session gets a note that names both models and the reason.
- A cancelled run and a content filter refusal never move. Neither does a TLS certificate error, which OpenCode does not hand to plugins.
- When another plugin has already switched the model, such as oh-my-opencode-slim, this one leaves it alone.
