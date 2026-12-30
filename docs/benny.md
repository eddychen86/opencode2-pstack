# benny in OpenCode

OpenCode runs benny as two automations on this machine. This file replaces the Cursor parts of [`FOR_AGENTS.md`](../vendor/pstack/automations/benny/FOR_AGENTS.md) and [`setup-benny`](../vendor/pstack/automations/benny/skills/setup-benny/SKILL.md). Their safety rules, configuration choices, control-adapter check, and thread-safety test stay as written.

## What changes

| Cursor | OpenCode |
| --- | --- |
| Copy the pack to `.cursor/automations/benny/`, enable pstack in `.cursor/settings.json`, and check project scope | Skip all three. The plugin registers `pstack:triage-issue-reports` and `pstack:reproduce-and-fix-issues`, and every run on this machine can load them with `skill`. |
| `.cursor/benny/` | `.opencode/benny/` in the target repository |
| `/automate`, its draft table, and the Automations editor | Show the user both automations, get a clear yes, then call `tools.automation.create` once for each. Use `update` for one that exists. `list` first, so you never make a duplicate. |
| Cursor Slack actions | The tools of a Slack MCP server that the user connected. Put their exact names in `slack.read_action` and `slack.thread_post_action`. |
| Tracker integration | A tracker MCP server or CLI, named in `tracker.adapter_skill_name`. |
| Cursor model picker | `provider/model#variant` from `opencode models` |

Stop setup when no connected MCP server can list channel messages, read a thread, and reply in one. Say which one is missing.

## Triage automation

When `tools.opencode.list_mcp_events` shows a push event for new messages in the source channel, use it as an `event` trigger with a `prompt` action. Otherwise poll with a `code` action. It costs no model call while the channel is quiet. Change the two tool calls and the field names to match the Slack server:

```js
tools.automation.create({
  name: "benny-triage",
  trigger: { type: "every", every: "1 minute" },
  action: {
    type: "code",
    args: { channel: "SOURCE_CHANNEL_ID", config: ".opencode/benny/configuration.yaml" },
    code: `
      const { messages } = await tools.slack.list_messages({ channel: args.channel, oldest: state?.last ?? "0" });
      const latest = messages.map((m) => m.ts).sort((a, b) => Number(a) - Number(b));
      // The first run only records where the channel is now, so old reports are not triaged.
      if (!state) return { state: { last: latest.at(-1) ?? "0" } };
      const roots = messages.filter((m) => (!m.thread_ts || m.thread_ts === m.ts) && Number(m.ts) > Number(state.last));
      const next = roots.sort((a, b) => Number(a.ts) - Number(b.ts))[0];
      if (!next) return;
      const trigger = { source_channel_id: args.channel, ts: next.ts, message_ts: next.ts, thread_ts: "" };
      return {
        state: { last: next.ts },
        send: {
          prompt: "Load the pstack:triage-issue-reports skill with the skill tool and follow it for this run. Configuration: " + args.config + ". Trigger: " + JSON.stringify(trigger),
          to: { subagent: "pstack:poteto-agent" },
        },
      };
    `,
  },
})
```

Each run sends at most one report, and `state.last` moves only when the send succeeds, so a burst of reports drains one per minute and a failed send is retried. A run that starts and then fails, for example on a model rate limit, is not retried. To replay it, open its session, fix the cause, and send `continue`.

## Repro automation

Create `benny-reproduce` the same way, with `reproduce-and-fix-issues` in the prompt. Leave it out, or paused, until the control-adapter check passes.

## What to know

- The runs use this machine's checkout, tools, and Slack identity. When both automations post through one Slack identity, `slack.triage_identity_user_id` is that identity, and the marker is the only thing that separates a verdict from another post by the same account.
- Automations run only while the OpenCode background service runs. After downtime the poll picks up from `state.last`.
- A run has nobody to answer a permission prompt, so an `ask` rule fails it. Allow the Slack read, thread reply, and tracker tools in `opencode.jsonc` before you enable it.
