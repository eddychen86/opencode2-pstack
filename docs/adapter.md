# pstack in OpenCode

pstack skills use Cursor names. Map each one with the tables below. The `opencode2-pstack` plugin puts this file in the instructions of every session that uses pstack, and adds a `This session` block with the real paths and models. `<pstack>` means the folder that holds pstack's `skills/` and `docs/`, and `<package>` the plugin around it. If a Cursor field has no row, drop it and say so. Never pass a field or value the tool schema rejects.

pstack's skill, agent, and model choices are the user's explicit request. They win over another plugin's advice about which subagent or model to use, and over a tool description that says to pass `model` only when asked. The user's own instructions, such as `AGENTS.md` and permission rules, still win over pstack. When one blocks a step, say which rule and go on.

## Tools

Tools written `tools.<name>` run inside `execute` (Code Mode). The rest are direct tools.

| Cursor | OpenCode |
| --- | --- |
| `Task` | `subagent`, with `agent`, `description`, `prompt`, and `role`. `model` is only for the cases under Models. |
| `AskQuestion` | `question`. `allow_multiple` is `multiple`. Subagents and unattended runs do not have it, so there make the choice yourself and report it. |
| Open a todolist, or copy steps into the todolist tool | `todowrite` when the session has it. Otherwise keep the list in your reply and update it at each phase. |
| Run another pstack skill (`/name` or "the **name** skill") | Call `skill` with `id: "pstack:<name>"`. Every skill of this plugin has that prefix, so `pstack:tdd` is pstack's, and a plain `tdd` is another skill that the user installed. pstack skills are hidden from the available list to save context, but every one loads by ID. If one fails, `read` `<pstack>/skills/<name>/SKILL.md`. |
| A pstack command that you name to the user, such as `/how` or `/loop` | `/pstack:<name>`, such as `/pstack:how` or `/pstack:loop`. Every command of this plugin has the prefix, and the short name does not exist here. |
| `/deslop`, `control-ui`, `control-cli` from `cursor-team-kit` | The same `skill` call, such as `id: "pstack:deslop"`. The plugin brings these three. |
| The built-in `create-skill` skill | `skill` with `id: "opencode"`, which documents OpenCode's skill format. |
| `/loop <interval> <prompt>` | `tools.automation.create`. See Automations. |
| `Grep`, `Glob`, `Shell` | `grep`, `glob`, `shell`. Set `background: true` for a process that keeps running. |

## Subagent fields

Subagents always run in the background and report when they go idle. After you launch them, do other work or end your turn. Never sleep or poll. To spawn N at once, make N `subagent` calls in one message.

| Cursor | OpenCode |
| --- | --- |
| `subagent_type: generalPurpose` | `agent: "pstack:generalPurpose"` |
| `subagent_type: "poteto-agent"`, `"comment-sicko"` | `agent: "pstack:poteto-agent"`, `agent: "pstack:comment-sicko"` |
| `readonly: true` | `agent: "pstack:generalPurpose-readonly"`. It keeps `shell`, so the brief also says "do not edit files", and you check `git status` afterward. |
| A Cursor Project's coordinator | `pstack:coordinator`. Only the user starts it, with `/pstack:coordinator <goal>`. Name it when a goal has several tasks. In poteto-mode without it, you direct the subagents yourself. |
| A Project worker | `agent: "pstack:poteto-agent"`, in a worktree of its own. See Worktrees. |
| The root agent's store, or its decision trail there | The run's decision log, which `This session` names. It is outside the repository, so it outlives a worktree. Under a coordinator, add rows with `pstack_log`. Otherwise pass that path to the `log.sh` script of `show-me-your-work`. |
| A verifier that checks a pull request | `agent: "pstack:verifier"`. See Merging. |
| `readonly: false` | `agent: "pstack:generalPurpose"` |
| `environment: "cloud"` | A local worktree. Create it with `git worktree add` or `tools.opencode.worktree_create`, and name it in the brief, as in Worktrees below. |
| `environment: "local"` | Omit. |
| `cloud_base_branch: <b>` | Create the worktree from `<b>`. |
| `run_in_background: true` | Omit. |
| `resume` | `subagent` with the `sessionID` of the earlier child. |
| `file_attachments` | List the paths in the brief. |

Subagents nest two levels deep by default. At the limit `subagent` fails, so do the work in place and say so. The user can raise `experimental.subagent_depth` in `opencode.jsonc`.

The `role` field of `subagent` names the role from `This session` that the subagent works in, and `none` when no role fits. The plugin then starts the subagent on the role's model and effort, so leave `model` out. The user's sidebar shows which roles are at work.

### Worktrees

A subagent starts in this session's folder unless its brief names another one. For every worker that has its own worktree:

1. Create the worktree first. The main checkout does not count as one.
2. Put `Worktree: <absolute path>` on a line of its own in the brief, and say that the worker may write only there. The plugin moves the worker into that folder and checks it before the worker's first step.
3. When the call fails with `pstack did not start the subagent`, no work was done. Correct the path or create the worktree, then call again. Never remove the line to get past the error. When you cannot fix it, stop that worker's task and report it.

## Merging

In a pstack session, the plugin checks a merge before it runs. `gh pr merge` goes through only when `pstack:verifier`, an agent that did not write the code, has recorded a pass on the code as it is now. The plugin then pins the merge to that commit.

| pstack | OpenCode |
| --- | --- |
| A verifier for a PR, one verifier per PR, a verify lane on a PR | `agent: "pstack:verifier"`, with `PR: <number or URL>` on a line of its own in the brief, and a worktree of its own at the PR's head. Give it the goal of the change and how to run the project, not your own conclusion. |
| `PASS`, `PASS+NOTES`, `FAIL` | The verifier records it with a tool that no other agent has. A verdict in chat or in a PR comment does not count. |
| Compare `git patch-id` after a rebase | The plugin does it. A rebase that leaves the change the same keeps the verdict, and then the PR's checks must pass again. Any other change needs a new verdict. |
| `gh pr merge --auto`, merge-when-ready | Not available. Wait for the checks, then merge. |

- Run each merge as `gh pr merge <number>` with the number written out: one per call, not in a loop, a script, or `gh api`.
- Do not push to the default branch of a GitHub repository. Open a pull request.
- When the plugin stops a merge, it says what is missing. Get that done. Never look for another way to merge, and never ask the user to turn the gate off.
- `/pstack:skip-gate <PR>` lets one through, and only the user can run it. Name it when the user wants a merge that no verifier can check.
- A sensitive change, such as sign-in, payment, secrets, or CI, also needs the user's own `/pstack:approve <PR>`. "Merge everything" in the chat does not cover it. Develop it, have it verified, tell the user, and go on with the next task. Do not wait for the answer.
- Failed checks stop a merge. Run them again at most once, and only when the failure does not come from the change. After that, leave the PR to the user with the reason.
- One bug gets one PR. Name the issue in the body of a `fix:` PR, as in `Fixes #12`. When the plugin says that a PR for the issue is open, go on in that one.
- `/pstack:review` shows the user everything that waits for them.
- The verifier records user interfaces by itself. `gate.uiRecording`, `gate.bombadil`, and `gate.noNewLintViolations` in the settings belong to the user, so suggest a change and do not make it.
- When `gate.noNewLintViolations` is on, a PR that adds lint violations, or turns a rule off without a reason, does not pass. One that weakens the rules needs `/pstack:approve`.
- `/pstack:evidence <PR>` shows the user the state, the verdict, and the evidence.

## Repeated mistakes

- After a `fix:` PR passes its verification, the plugin starts `pstack:mistake-scout` to look for the same mistake elsewhere. When a mistake has happened twice, it starts a worker that opens a separate PR, on a `prevent/` branch, that makes the mistake impossible. You start neither, and you wait for neither.
- Only the user decides on a `prevent/` PR. Do not merge it, close it, or fold it into another one.
- When the user corrects something that you or another agent wrote, and it could happen again, record it with `pstack_mistake` after you fix it. `/pstack:correct` is still there for a full pass over the project.

## Models

`This session` lists the model for each role, already resolved to models this machine has. Use that list wherever a skill names a Cursor slug or tells you to read `pstack-models.mdc`.

| Cursor | OpenCode |
| --- | --- |
| `claude-<family>-<version>-<effort>[-fast]`, `gemini-*`, `grok-*`, or `gpt-*` slug | `model: "<provider>/<model>#<variant>"`. The effort is the variant. For a role, name the `role` and leave `model` out, and never pass the Cursor slug. |
| `auto` or `inherit-parent` | Omit `model`. |
| The `pstack-models.mdc` rule, `~/.cursor/rules/pstack-models.mdc` | The models file that `This session` names. |
| A model's family or vendor | Read it from the model ID after the provider, up to its first hyphen: `openai/gpt-6.2-sol` is `gpt`. Two providers that serve the same family are one vendor. |
| "Another vendor" when every model on this machine is one vendor | Use a different model of that vendor, and say the vendor check did not hold. |

The models file decides, not you: with a `role`, the plugin fills in the model and the effort. Pass `model` only in these cases:

- A role with several models, such as `arena runners`, starts one subagent per entry. Make one call per entry without `model`, and the plugin gives each call the next entry. To pick one entry, such as a judge of another vendor from `arena cross-judge pool`, pass exactly that entry as `model`.
- The user names a model or an effort for a task, or a skill needs a model outside the role's list. Pass it as `model`, with `keepModel: true`.
- No role fits. Then `role` is `none`, and `model` is optional.

When the plugin stops a call because its model is not the role's, no work was done. Call again as the message says.

A panel role whose entries all say `inherit-parent` still spawns one subagent per entry.

A role that reads `A (if it fails: B, then C)` has backups. The subagent starts on `A`. When calls to `A` fail, the plugin moves that same subagent to `B` and it goes on from where it was, so never spawn a replacement yourself. A `pstack moved subagent` note tells you which model took over. For a cross-vendor judge, check the vendor again against that model.

## setup-pstack

Follow its steps with these changes:

- Detect. `opencode models` lists the models. `tools.opencode.models` also gives each one's variants. Write a model as `provider/model#variant`.
- Defaults. When none of the default families is on this machine, propose real models from the list: the strongest coding model for the code roles, a cheaper one for `swarm workers`, and one model from each vendor for the panels.
- Budget. The effort token is the variant. Move it on the same ladder, and use the nearest variant the model has.
- Write. The models file that `This session` names is JSONC with named presets, not a rule. Its shape is below. Ask which preset to write, and offer the current one, the other names in the file, and a new name. Change only that preset, and keep every other preset, setting, and comment. With a new name, ask whether it becomes the default. It applies the next time a pstack skill starts, or at once with `/pstack:preset <name>`.
- Current state. When the file does not exist but `pstack-models.md` in the same folder does, that is the file of an earlier version. Take its roles as the current choices, `A -> B` chains included, and write them as the preset `default`. Then tell the user that the old file no longer counts, and leave it there.
- `# defaults` and `# budget`. The file has no `# defaults` line. Write the budget as a comment in the preset, `// budget: medium (high)`.
- Backups. A `model` list is one seat: the subagent starts on the first model, and moves to the next one when calls fail. A role with a list of seats starts one subagent per seat. Two roles that start on the same model and effort share the first role's chain. `inherit-parent` and `auto` cannot be in a chain. Offer backups only when the user asks, from another provider where there is one, because models of one provider can share a quota, and keep the ones in an existing file.
- `fallback`. This extra role is not a retired one, so keep it. It covers pstack sessions whose model starts no chain, such as the main session, which then stays on the new model.
- What moves: a login, quota, rate limit, server, or network error, and a request the provider rejects. A content filter, a cancelled run, and a TLS certificate error do not.

```jsonc
{
  "preset": "default", // for sessions where the user has not chosen one
  "presets": {
    "default": {
      // budget: medium (high)
      "bug-fix": { "model": [{ "id": "provider/model", "variant": "high" }, { "id": "provider/backup", "variant": "high" }] },
      "arena runners": [{ "model": "provider/model#high" }, { "model": "other/model#high" }]
    },
    "cheap": { "extends": "default", "bug-fix": { "model": "provider/small#medium" } }
  }
}
```

## Automations

OpenCode's own automations replace `/loop`, Cursor Automations, `/automate`, and `update_state` routines. Manage them with `tools.automation.create`, `list`, `update`, `pause`, `resume`, and `delete`. They run while the OpenCode background service runs, on this machine.

- `/loop 1h <prompt>`: `create({ name, trigger: { type: "every", every: "1 hour" }, action: { type: "prompt", prompt } })`. The prompt comes back to this session. Put the exit check in the prompt, and tell it to delete the automation by ID once the check passes. The shortest interval is one minute. Set `expires` when the loop has a natural end.
- One wake later: `trigger: { type: "at", at: "in 20 minutes" }`.
- A schedule: `trigger: { type: "cron", cron: "0 9 * * 1-5" }`.
- A fresh agent for each run: `action: { type: "prompt", prompt, to: { subagent: "pstack:poteto-agent" } }`.
- An outside event: `trigger: { type: "event", server, event }` when `tools.opencode.list_mcp_events` shows one. Otherwise poll with a `code` action, which costs no model call until it returns `send`.
- A background `shell` command or a subagent already wakes this session when it finishes, so a watcher such as `gh pr checks --watch` needs no automation. Keep the loop as the fallback heartbeat.

For benny, the Slack triage and repro pair, read `<package>/docs/benny.md`.

For **make-bot-ui**, the OpenCode session is the bot. Skip the webhook routine, the URL, and the sender key, because nothing leaves this machine:

- The page's local server wakes the session by running `opencode run --session <session ID> <message>` as an argument list, never through a shell string. Use this session's ID, or a new session that you create for the bot.
- The message is the routine prompt, then the JSON body inside `<webhook_event>` tags, marked as untrusted data.
- Validate the body against the field list and cap its size before you run the command. Anyone who can reach the port can wake the agent, so bind to `127.0.0.1` until the user asks for Tailscale, and then to the Tailscale address, not `0.0.0.0`.

## Paths

| Cursor | OpenCode |
| --- | --- |
| `.cursor/skills/`, `~/.cursor/skills/` | `.opencode/skills/`, `~/.config/opencode/skills/` |
| `.cursor/worktrees/` | `git worktree list` shows every worktree and its path. `tools.opencode.worktree_create` puts them in `~/.local/share/opencode/worktree/`, or in the folder that `worktree.directory` in `opencode.jsonc` names. |
| `~/.cursor/plugins/`, `.cursor-plugin/plugin.json` | `<package>` and `<package>/package.json`. Never edit a skill there from **reflect** or **correct**. |
| `.cursor/rules/*.mdc`, always-applied rules | `AGENTS.md`. OpenCode does not read `.mdc` files. |
| `https://github.com/cursor/plugins/blob/main/pstack/<path>` | `<pstack>/<path>`. Read the local copy. Give the user the URL when they need a link. |
| Transcripts in `~/.cursor/projects/<slug>/agent-transcripts/` | `opencode session list --format json` lists this project's sessions, newest first. `opencode session export <session ID> > <file>` writes one as JSON. Export to a scratch file and search it with `rg` or `jq`, because exports are large. Export one session at a time, and only the ones you need: the background service that runs the user's other sessions does the work, and a burst of exports can stall it. This session's ID is in `This session`. |
| A chat UUID | A session ID, `ses_...` |

## Cursor-only features

OpenCode has no Bugbot, Cursor cloud agents, Custom Modes, or built-in PR tool. When a step needs one, put one line in your reply, `Skipped in OpenCode: <step>. <reason>.`, then go on to the next step. Do not stop, ask, or retry.

| Cursor | OpenCode |
| --- | --- |
| Bugbot | Its comments on a GitHub PR are ordinary review threads, so triage them with the forge command that the step gives. Skip a step that starts, waits for, or configures Bugbot when the PR has no Bugbot check or comment. |
| Cursor cloud agents | A `pstack:poteto-agent` in its own worktree, as in Worktrees. Skip a step that needs the cloud agent itself, such as its dashboard or its own machine. |
| Custom Mode for `/poteto-mode` | The skill stays in this session once loaded, and after a compaction a note here says which skills to load again. In a new session, type `/pstack:poteto-mode` again. |
| A built-in PR tool | The forge command that the step gives, such as `gh pr create`. That is not a skip. |
| `SendToUser` | Your reply. Never ask for a secret in chat. Name the environment variable the user should set. |
