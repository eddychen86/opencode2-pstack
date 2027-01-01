# How it works

[繁體中文](../zh-TW/how-it-works.md) · [All documentation](../../README.md#documentation)

pstack is written for Cursor: its skills tell the model to use Cursor's tools, models, and automations. This plugin does not rewrite those skills. It loads them almost unchanged, and adds an [adapter](../adapter.md) that tells the model what each Cursor name is in OpenCode. What a text cannot do, the plugin does in code.

## From pstack to OpenCode

```mermaid
flowchart LR
  subgraph package["In this package"]
    upstream["cursor/plugins<br/>at a fixed commit"] --> vendor["vendor/<br/>pstack's own files"]
    patches["patches/<br/>4 small changes"] --> vendor
    adapter["docs/adapter.md<br/>Cursor name to OpenCode name"]
  end
  yours["opencode2-pstack.jsonc<br/>your models"]
  vendor --> plugin(["opencode2-pstack"])
  adapter --> plugin
  yours --> plugin
  subgraph opencode["In OpenCode"]
    skills["66 skills<br/>pstack:*"]
    commands["74 commands<br/>/pstack:how, /pstack:loop, ..."]
    agents["1 agent, 6 subagents"]
    hooks["Hooks<br/>adapter, backups, compaction, merge gate"]
  end
  plugin --> skills
  plugin --> commands
  plugin --> agents
  plugin --> hooks
```

## When you run a command

The adapter joins a session only when it uses pstack, so your other sessions stay as they were.

```mermaid
sequenceDiagram
  actor You
  participant Plugin as opencode2-pstack
  participant Main as Main model
  participant Sub as Subagent
  You->>Plugin: /pstack:how does login work?
  Plugin->>Main: The pstack:how skill, as pstack wrote it
  Plugin->>Main: The adapter, the real paths, and a model for each role
  Note over Main: The skill says: Task, generalPurpose, readonly<br/>The adapter says: subagent, pstack:generalPurpose-readonly
  Main->>Sub: Starts it with OpenCode's own tool
  Plugin->>Sub: The adapter again, for the subagent's session
  Sub-->>Main: What it found
  Main-->>You: The explanation
```

## Cursor-only parts

Each Cursor name in a skill ends in one of three ways:

```mermaid
flowchart TD
  step["A pstack step names something from Cursor"] --> has{"What does OpenCode have?"}
  has -->|"The same thing,<br/>under another name"| rename["Use OpenCode's name<br/>Task, AskQuestion, model names, paths"]
  has -->|"Other parts that<br/>can do the job"| rebuild["Build it from those parts<br/>cloud agents, /loop, Benny, Custom Mode"]
  has -->|"Nothing"| skip["Skip the step, say so in one line,<br/>and go on<br/>Bugbot setup, the cloud dashboard"]
```

| In Cursor | In OpenCode | What is different |
| --- | --- | --- |
| Model names such as `claude-...-high` | The same model on your machine, as `provider/model#variant` | The parent's model takes over when you do not have it |
| Custom Mode for `/poteto-mode` | The skill stays in the session, and a note brings it back after a compaction | Type `/pstack:poteto-mode` again in a new session |
| Cloud agents | A `pstack:poteto-agent` in its own Git worktree | It runs on your machine, not in the cloud. The plugin starts it inside the worktree, or not at all |
| `/loop` and Automations | OpenCode's own automations | They run only while the OpenCode service runs |
| Benny's Slack triggers and actions | An automation that polls Slack through your Slack MCP server | You connect that server yourself |
| The webhook of `/make-bot-ui` | The page's local server runs `opencode run --session` | Nothing leaves your machine |
| Chat transcripts in `~/.cursor` | `opencode session export` | Skills read OpenCode's sessions, not Cursor's |
| Cursor's pull request tool | A command such as `gh pr create` | You need that command installed |
| Bugbot | Comments it left on a GitHub pull request are still handled | Steps that start or set up Bugbot are skipped |

The model follows the adapter as instructions, so these steps depend on how well your model follows them. The plugin itself handles names, worktree folders, model backups, permissions, and the note after a compaction in code.

## Loops and Benny

Both run on OpenCode's automations, on your machine:

```mermaid
flowchart LR
  loop["/pstack:loop 1h babysit PR 12"] --> every["Automation<br/>every hour"]
  every --> same["The same session<br/>does the work"]
  same --> done{"Check passes?"}
  done -->|"No"| every
  done -->|"Yes"| remove["Deletes the automation"]
```

```mermaid
flowchart LR
  slack["New report<br/>in Slack"] --> poll["Automation looks every minute<br/>no model call while it is quiet"]
  poll --> triage["Triage run<br/>a new pstack:poteto-agent"]
  triage --> reply["One reply in the thread<br/>with a verdict"]
  reply --> bug{"Bug or<br/>performance?"}
  bug -->|"Yes"| repro["Repro run, once you turn it on<br/>may open a draft pull request"]
  bug -->|"No"| stop["Stops"]
```

## When a model fails

You choose the backups under [Models and backups](./models.md). The plugin then decides after each failed call:

```mermaid
flowchart TD
  fail["A model call fails<br/>in a pstack session"] --> kind{"Content filter, or already<br/>switched by you or another plugin?"}
  kind -->|"Yes"| leave["Leave it alone"]
  kind -->|"No"| next{"Is there a backup?"}
  next -->|"No"| report["OpenCode retries as usual,<br/>then reports the error"]
  next -->|"Yes"| retry{"Can a retry help soon?"}
  retry -->|"Yes: rate limit,<br/>server error, lost connection"| again["Try the same model again<br/>up to 3 tries in all"]
  again -->|"Still fails"| move
  retry -->|"No: login, quota,<br/>rejected request, long wait"| move["Move the same session<br/>to the backup model"]
  move --> go["Go on from the failed step<br/>and tell the parent session"]
```

## After a compaction

OpenCode replaces old messages with a summary when a session gets long, and the text of loaded skills goes with them:

```mermaid
flowchart LR
  long["The session gets long"] --> compact["OpenCode writes a summary<br/>the skill text is gone"]
  compact --> note["The plugin adds a note<br/>which skills were loaded"]
  note --> reload["The model loads poteto-mode again<br/>before other work"]
  reload --> resume["The run goes on<br/>from the summary"]
```
