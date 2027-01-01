# opencode2-pstack

[繁體中文](./README.zh-TW.md)

[pstack](https://github.com/cursor/plugins/tree/main/pstack) for OpenCode v2: its skills, subagents, and automations, with a model per role and automatic fallback to a backup model.

This is an unofficial port. It is not made or endorsed by Cursor, by pstack's author, or by OpenCode.

## Install

Needs OpenCode 2.6 or later.

```sh
opencode plugin add github:eddychen86/opencode2-pstack
```

### Update

The plugin stays on the version you installed. To get a newer one, run these in the same folder:

```sh
opencode plugin list    # repeat until it shows opencode2-pstack
opencode plugin update
```

Without the first step, `update` can wrongly say `No plugin updates available`, because it does not wait for the plugins to load. That is [a known OpenCode bug](https://github.com/anomalyco/opencode/issues/54654).

To update automatically, change the entry in `plugins` to `github:eddychen86/opencode2-pstack#main`. OpenCode then checks at startup and every 24 hours, and installs whatever is on `main`.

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

Type `/pstack:poteto-mode` with a task, or `/pstack:poteto-help` to ask what fits.

### Names

Every command, skill, and subagent of this plugin starts with `pstack:`, such as `/pstack:how`, so none of them replaces or mixes with yours. Type `/pstack:` to find the commands. To attach a skill inside a prompt, type `@pstack:<name>`. pstack's own texts, such as [the guide](./vendor/pstack/docs/guide), leave out the prefix: their `/how` is `/pstack:how` here.

Do not load this plugin next to another copy of pstack.

## What you get

- 66 skills, each with a command: all 63 from pstack, plus `deslop`, `control-ui`, and `control-cli` from cursor-team-kit. [See the list](#skills).
- The agent `pstack:coordinator`, which hands out work and changes nothing. [See how](#coordinator).
- After a bug fix, a search for the same mistake elsewhere, and a pull request that makes it impossible. [See how](#repeated-mistakes).
- Noodle mode, a beta that is off by default: works through your list of ready tasks by itself, up to verified pull requests. [See how](#noodle-mode).
- The subagents `pstack:poteto-agent`, `pstack:verifier`, `pstack:mistake-scout`, `pstack:comment-sicko`, `pstack:generalPurpose`, and `pstack:generalPurpose-readonly`.
- A merge gate: in a pstack session, an agent can merge a pull request only after another agent has verified it. [See how](#merge-gate).
- `/pstack:loop` and Benny on OpenCode's own automations.
- [An adapter](./docs/adapter.md) that maps Cursor's names to OpenCode's. It joins the instructions only in sessions that use pstack.
- A note after each compaction that names the skills to load again, so a long run stays in poteto-mode.

Cursor-only features are rebuilt from OpenCode's own parts where that works, and skipped with a one-line note where it does not. [See how it works](#how-it-works).

The plugin lets agents reach its own folder without a permission prompt. Its own subagents cannot ask you questions, and the read-only one and the verifier cannot edit files or start subagents. It changes no other permission.

## Skills

### Start

| Command | What it does |
| --- | --- |
| `/pstack:poteto-mode` | Picks a playbook for your task and works through it with checks |
| `/pstack:poteto-help` | Answers questions about pstack and points to the right skill |
| `/pstack:setup-pstack` | Chooses the model and effort for each role |
| `/pstack:preset` | Chooses which preset of models this session uses |
| `/pstack:figure-it-out` | Designs a playbook for large work that no other one fits |

### Understand

| Command | What it does |
| --- | --- |
| `/pstack:how` | Explains how code works, and where new code belongs |
| `/pstack:why` | Finds the reasons and history behind a decision, with sources |
| `/pstack:teach` | Combines `how` and `why` into one plain explanation |
| `/pstack:recall` | Rebuilds your recent context from sessions and live state |
| `/pstack:ketchup` | Shows what changed since your last message, and what waits for you |
| `/pstack:ketchup-video` | The same, with a short subtitled video |
| `/pstack:bro` | Says the last message again in plain words |
| `/pstack:in-your-own-words` | Says back what it thinks your goal and problem are |

### Shape and design

| Command | What it does |
| --- | --- |
| `/pstack:sharpen` | Makes a task deeper, not bigger, and rewrites the prompt |
| `/pstack:reframe` | Teaches the expert words for your idea, and rewrites it with them |
| `/pstack:architect` | Sketches types, signatures, and modules before code |
| `/pstack:arena` | Runs several attempts at one task and merges the best parts |

### Test and review

| Command | What it does |
| --- | --- |
| `/pstack:interrogate` | Has several models try to break a change or a design |
| `/pstack:blast-radius` | Finds what a change could break elsewhere, by running real code |
| `/pstack:tdd` | Writes the failing test first |
| `/pstack:evidence` | Shows a pull request's state, its verdict, and where the evidence is |
| `/pstack:review` | Lists the pull requests that wait for you, and what happened since you last looked |
| `/pstack:approve` | Approves a pull request that touches sensitive files |
| `/pstack:skip-gate` | Lets one pull request merge without a verdict |
| `/pstack:benchmark-checklist` | Checks a performance measurement before you trust it |
| `/pstack:create-verification-skill` | Writes a project skill that drives your app as a user does |
| `/pstack:maintain-verification-skill` | Keeps that skill in line with the app |
| `/pstack:create-formal-verification-skill` | Writes a project skill that formally verifies the riskiest code |
| `/pstack:maintain-formal-verification-skill` | Keeps that verification in line with the code |
| `/pstack:statechart` | Checks a TLA+ model or a Lean 4 proof, and draws it |

### Run more at once, or for longer

| Command | What it does |
| --- | --- |
| `/pstack:coordinator` | Turns this session into a coordinator that hands a goal to workers |
| `/pstack:noodle-mode` | Takes ready tasks from `todos.md`, GitHub, Linear, or Jira by itself, up to verified pull requests (beta) |
| `/pstack:swarm` | Splits work over parallel subagents and returns one report |
| `/pstack:show-me-your-work` | Logs each decision with its evidence, for you to review later |
| `/pstack:loop` | Repeats a prompt on an interval until its check passes |

### Write and clean up

| Command | What it does |
| --- | --- |
| `/pstack:unslop` | Removes AI habits from any writing |
| `/pstack:technical-writing` | Applies a technical writing standard to docs |
| `/pstack:no-comments` | Removes needless code comments |
| `/pstack:no-prose` | Replaces written rules for agents with code, types, lints, and tests |
| `/pstack:typescript-best-practices` | Guides work on TypeScript files |
| `/pstack:deslop` | Cleans AI habits out of a diff |

### Learn from sessions

| Command | What it does |
| --- | --- |
| `/pstack:reflect` | Turns lessons from this session into skill edits |
| `/pstack:correct` | Finds repeated agent mistakes in a repository and makes them impossible |
| `/pstack:automate-me` | Writes a personal skill from the way you work |

### Control apps and automate

| Command | What it does |
| --- | --- |
| `/pstack:control-ui` | Drives and inspects a web, IDE, or Electron UI |
| `/pstack:control-cli` | Drives and profiles an interactive CLI or TUI |
| `/pstack:make-bot-ui` | Builds a local page whose buttons wake an agent session |
| `/pstack:setup-benny` | Sets up Benny, which triages and reproduces Slack bug reports |
| `/pstack:triage-issue-reports` | Benny's triage step, run by its automation |
| `/pstack:reproduce-and-fix-issues` | Benny's repro step, run by its automation |

Another 24 commands start with `/pstack:principle-`, such as `/pstack:principle-fix-root-causes`. Other skills load them when they need one. [The guide](./vendor/pstack/docs/guide/08-principles.md) explains each.

## Models and backups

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

The roles are `feature, refactoring`, `bug-fix`, `perf-issue`, `hillclimb`, `judgment and prose`, `arena runners`, `arena cross-judge pool`, `swarm workers`, and `interrogate reviewers`. A role you leave out uses pstack's default model when you have it, and the parent's model when you do not. One more role, `coordinator`, sets the model of [the coordinator](#coordinator). Without it, the coordinator keeps the session's model.

### Choose a preset for this session

`/pstack:preset` opens a menu, and `/pstack:preset cheap` switches directly. Neither calls a model.

- The choice counts for this session only, and stays after a restart. Other sessions and the default do not change.
- It counts for subagents that start after the switch. A subagent that already runs keeps its models and backups.
- It does not change the model of the main session. Choose that in OpenCode as usual.
- The menu needs the terminal UI. In another client, type the name.

A `pstack-models.md` from an earlier version still works until `opencode2-pstack.jsonc` exists. `/pstack:setup-pstack` moves its roles into a preset.

How a move works:

- Pick a backup from another provider. Models of one provider can share a quota, and then the backup fails too.
- A login, quota, or request error moves at once. A rate limit, server error, or lost connection gets up to three tries first, fewer in a long chain.
- The same session goes on from the step that failed, so tools that already ran do not run again.
- The parent session gets a note that names both models and the reason.
- A cancelled run and a content filter refusal never move. Neither does a TLS certificate error, which OpenCode does not hand to plugins.
- When another plugin has already switched the model, such as oh-my-opencode-slim, this one leaves it alone.

## Merge gate

In a session that uses pstack, an agent cannot merge its own unchecked work. The plugin stops `gh pr merge` until `pstack:verifier`, an agent that did not write the code, has run the change and recorded a pass with evidence.

- The verdict belongs to the code as it was. New code needs a new verdict. A rebase that changes nothing keeps it, once the checks on GitHub pass again.
- Failed checks stop a merge too. When GitHub requires some of them, only those count. An agent can run the checks of a commit again once, not until they pass.
- A pass needs a file as evidence: a screenshot or a recording for a user interface, a terminal log for a command line, and test output for the rest. A linter alone does not count.
- The evidence stays in `~/.local/share/opencode2-pstack/`, and is not uploaded. `/pstack:evidence 12` shows the state of PR 12 and where its evidence is, without a model call.
- `/pstack:skip-gate 12 <reason>` lets PR 12 through as it is now. Only you can run it. `/pstack:skip-gate push <reason>` does the same for one push to the default branch.
- A pull request that touches sign-in, payment, secrets, or the gate itself also needs you: `/pstack:approve 12` shows the files and the verdict, and asks. A go-ahead in the chat does not count. When the code changes, it needs a new approval.
- One bug gets one pull request. A second `fix:` pull request for the same issue is stopped, and the agent gets the link to the first. Features can have several.
- `/pstack:review` lists what waits for your approval, what you can merge, what is stuck and why, and what was merged, stopped, or let through since you last looked.
- Merges that you make yourself, on GitHub or in a terminal, and sessions without pstack are not affected.

Change it for all projects in `~/.config/opencode/opencode2-pstack.jsonc`, or for one project in `.opencode/opencode2-pstack.jsonc`. The project's values win. They are read from the target branch, so a pull request cannot turn the gate off for itself.

```jsonc
{
  "gate": {
    "merge": "block", // "warn" only tells you, "off" checks nothing
    "sensitivePaths": ["admin/", "*.pem"], // added to the built-in list
    "onePrPerBug": "block", // or "warn", or "off"
    "ciReruns": 1, // for each commit
    "uiDriver": "playwright" // or "browse", for the OpenCode Browse extension
  }
}
```

The built-in sensitive paths are those that contain `auth`, `login`, `session`, `permission`, `payment`, `billing`, `checkout`, or `secrets`, and `.env*`, `.github/workflows/`, and `.opencode/`. In your own file, an entry such as `"!session"` takes a built-in one away. A project's file cannot. The verifier can mark other changes as sensitive, and no agent can take that mark back.

What it cannot do: it knows that the evidence exists and has not changed, not that it is true, so look at it for changes that matter. An agent that hides a merge inside a script can get past it. To close that, require passing checks on GitHub too. It covers GitHub only, and it needs `gh`, signed in.

## Repeated mistakes

Agents copy what they find in a repository, mistakes included. After a pull request titled `fix:` passes its [verification](#merge-gate), the plugin does this in the background:

1. `pstack:mistake-scout`, which can only read, names the mistake and searches the whole repository for it. Every place it reports has a file and a line, and the plugin checks that the line exists.
2. The result goes into `~/.local/share/opencode2-pstack/<project>/mistakes.tsv`, which counts across sessions. The bug itself counts as one. When you correct an agent, it should note that there too, but nothing forces it to.
3. From two on, a worker opens a separate pull request on a `prevent/` branch. It fixes the other places, and adds the strongest guard that fits: architecture, types, a lint, a test, or a document as the last choice. It shows that the guard fails on the old code.
4. You decide on that pull request. An agent can merge it only after your `/pstack:approve`. When you close it, the plugin does not propose the same guard again.

A project has one open guard at a time, and the next one waits. While the bug fix is open, the guard's pull request goes on top of it. Whether two places are the same mistake is a model's judgment, so check the list in the pull request. Each bug fix costs one more agent, and a guard costs two.

```jsonc
{
  "prevention": {
    "afterBugFix": "pr", // "record" only searches and counts, "off" does nothing
    "weeklyScan": false // true: once a week, also look through new commits and reviews
  }
}
```

The weekly look runs only while OpenCode runs with the project open, and only when there are new commits.

## Coordinator

For a goal with several tasks, `/pstack:coordinator <goal>` turns the session into an agent that only hands out work. It splits the goal, creates a worktree and starts a worker for each task, has each pull request verified, and reports the state of every task. For one small change, `/pstack:poteto-mode` is faster and cheaper.

- It cannot edit files, commit, push, open a pull request, or merge. Its shell runs only commands that read, `git fetch`, `git worktree add`, and changes to issue labels and state. The plugin stops everything else, so this does not depend on the model. The workers keep their own permissions.
- You merge the pull requests, or tell another session to. `/pstack:review` lists them.
- Its decisions go to `~/.local/share/opencode2-pstack/<project>/<session>/decisions.tsv`. Agents can add rows, and not change them. After a compaction or a restart, the coordinator goes on from there.
- `/pstack:coordinator off` gives the session its agent and model back.

## Noodle mode

> [!WARNING]
> **Noodle mode is a beta that still has to be tested.** It may not work for you, above all with Linear and Jira, which were only tested against simulated servers so far. Try it on a small task first, and [report what goes wrong](https://github.com/eddychen86/opencode2-pstack/issues).

Noodle mode works through a list of tasks while you are away. For each task the plugin creates a branch and a worktree, starts a worker, and has another agent verify the result. You only merge. It is off until you start it, and nothing starts it by itself.

### Use it

1. Choose where the tasks are, and [set that source up](#sources-and-their-settings). `todos.md` needs no settings.
2. Type `/pstack:noodle-mode` in a session, with a flag from the table when you want another source.
3. Look at the tasks with `/pstack:noodle-mode status`, and merge what is verified.
4. End it with `/pstack:noodle-mode stop`.

| After `/pstack:noodle-mode` | What it does |
| --- | --- |
| nothing | Starts with the `source` in your settings, which is `todos.md` by default. Shows the status when it already runs |
| `--todo`, `--github`, `--linear`, `--jira` | Starts with this source |
| `--auto` | Starts with the tracker that it can use. It asks you when there are several, and uses `todos.md` when there is none |
| `--for 3h` | Takes no new tasks after this time. It goes together with a source |
| text, such as `keep the changes small` | Goes to every worker. Write it after the flags |
| `status` | Shows how every task stands. `/pstack:review` does too |
| `pause`, `resume` | Takes no new tasks, and goes on |
| `stop` | Lets the tasks in work finish, then ends |
| `stop --now` | Interrupts the tasks in work, and keeps their worktrees |

`/pstack:poteto-mode --noodle` starts it too, with the same flags.

What you can expect of each task:

- **It fails the verification:** it goes back to its worker once. After a second failure it is blocked.
- **It is blocked:** the status says why. A new start tries it again, and so does a tracker's ready label that you set again.
- **It is verified:** the pull request waits for you. After your merge, the plugin ticks the task or closes the issue.
- **You change its text during the work:** the work stops and waits for you.
- **The project has no GitHub remote:** the result is a verified local branch. Merge it with `git merge`, because a squash or a rebase leaves no trace that the plugin could find.

And of the mode as a whole:

- It works on two tasks at once. It takes no new ones after 8 hours, or while five pull requests wait for you. It pauses after three blocked tasks in a row, or when the model does not answer and has no backup.
- The session is a [coordinator](#coordinator) until the mode stops. While it runs, no agent in the project can merge, whatever `gate.merge` says, and a user interface needs a recording as evidence.
- It makes no model call while nothing is ready. After a restart of OpenCode it goes on once OpenCode opens the project again.

### Sources and their settings

Put the settings into `.opencode/opencode2-pstack.jsonc` in the project. Your own file, `~/.config/opencode/opencode2-pstack.jsonc`, works too, and the project's values win. You need only the block of your source.

#### `todos.md`

```jsonc
{
  "noodle": { "source": "todo" } // the default, so you can leave it out
}
```

Write the tasks into `todos.md`, in the root of the project. It takes the open ones under `## Ready`, and agents cannot edit the file:

```md
## Ready

- [ ] Add a CSV export to the orders page
  Indented lines below belong to the task.
```

#### GitHub Issues

```jsonc
{
  "noodle": {
    "source": "github",
    "label": "pstack:ready"
  }
}
```

Sign in with `gh auth login`, and create the label `pstack:ready` in the repository.

#### Linear

Connect Linear's MCP server to OpenCode once. Noodle mode uses that sign-in, so it needs no API key. Do not use the `/mcp/readonly` address, because noodle mode sets labels and states.

```sh
opencode mcp add linear --url https://mcp.linear.app/mcp --global
opencode mcp auth linear
```

```jsonc
{
  "noodle": {
    "source": "linear",
    "label": "pstack:ready",
    "linear": {
      "team": "ENG",      // required: the part before the number in ENG-5
      "project": "Shop",  // optional: only the issues of this Linear project
      "server": "linear"  // optional: the name of the MCP server in OpenCode
    }
  }
}
```

The plugin creates its labels in the team when it starts.

#### Jira

It works with Jira Cloud. Keep `?tools=all` in the address, or the tools for the history and the workflow are missing. An admin of your Atlassian organization may have to allow the connection.

```sh
opencode mcp add jira --url "https://mcp.atlassian.com/v2/mcp?tools=all" --global
opencode mcp auth jira
```

```jsonc
{
  "noodle": {
    "source": "jira",
    "label": "pstack:ready", // without spaces
    "jira": {
      "project": "SHOP",              // required: the part before the number in SHOP-7
      "site": "example.atlassian.net", // required only when your sign-in reaches several sites
      "startStatus": "In Progress",   // the status when the work starts
      "doneStatus": "Done",           // the status after your merge
      "server": "jira"                // optional: the name of the MCP server in OpenCode
    }
  }
}
```

When your workflow has no direct step to one of these statuses, the issue stays where it is, and a comment says so.

#### Issues in GitHub, Linear, and Jira

Write into the issue what to build and when it is done, then give it the label `pstack:ready`. The plugin takes the most urgent one first, and shows the progress:

| Step | Label | Linear and Jira |
| --- | --- | --- |
| In development | `pstack:in-progress` | The issue moves to the started state |
| Being verified | `pstack:verifying` | |
| Waits for your merge | `pstack:awaiting-approval` | The issue links to the pull request |
| Blocked | `pstack:blocked` | A comment says why |
| Merged | none | The issue moves to the done state |

An issue whose text was edited after it got the label waits until you set the label again, so agents only work on what you have read.

### All settings

These are the defaults. `linear` and `jira` are above.

```jsonc
{
  "noodle": {
    "source": "todo",            // or "github", "linear", "jira", "auto"
    "label": "pstack:ready",     // the label that says an issue is ready
    "checkEvery": "10 minutes",  // how often it looks for new tasks
    "maxParallel": 2,            // tasks in work at once
    "maxAwaitingApproval": 5,    // takes nothing new while this many wait for you
    "stopAfter": "8 hours"       // takes nothing new after this time
  }
}
```

## How it works

pstack is written for Cursor: its skills tell the model to use Cursor's tools, models, and automations. This plugin does not rewrite those skills. It loads them almost unchanged, and adds an [adapter](./docs/adapter.md) that tells the model what each Cursor name is in OpenCode. What a text cannot do, the plugin does in code.

### From pstack to OpenCode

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

### When you run a command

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

### Cursor-only parts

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

### Loops and Benny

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

### When a model fails

You choose the backups under [Models and backups](#models-and-backups). The plugin then decides after each failed call:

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

### After a compaction

OpenCode replaces old messages with a summary when a session gets long, and the text of loaded skills goes with them:

```mermaid
flowchart LR
  long["The session gets long"] --> compact["OpenCode writes a summary<br/>the skill text is gone"]
  compact --> note["The plugin adds a note<br/>which skills were loaded"]
  note --> reload["The model loads poteto-mode again<br/>before other work"]
  reload --> resume["The run goes on<br/>from the summary"]
```

## Thanks

Some ideas and two fixes come from [pstack-claude](https://github.com/michael-denyer/pstack-claude) by Michael Denyer: the check that a subagent is in its worktree, the prefix on subagents, the `statechart` fixes, and the cache for `watch-pr`. [The notices](./THIRD_PARTY_NOTICES.md) list the code.

## Develop

```sh
bun install
bun run check
```

`check` runs the type check, the unit tests, and the end-to-end tests. Those start a private OpenCode server with fake providers, so they call no real model and leave your config alone. They also pack the plugin and install it from a local registry. Set `OPENCODE_BIN` to test another OpenCode release.

The end-to-end tests cover:

| Area | What they check |
| --- | --- |
| Install | The packed plugin installs, and every command loads its own skill |
| Backups | 15 cases, such as a login error, a rate limit, a broken stream, a cancelled run, and a main session |
| Names | Every command has the prefix, and your skills and commands of the same name stay yours |
| Worktrees | A subagent starts inside the worktree its brief names, and a wrong path or the main checkout stops it before it runs |
| Automations | A loop comes back to its session and ends itself, Benny's poll starts one triage per report from a fake Slack server, and `opencode run` wakes a session as `make-bot-ui` does |
| Scripts | The two fixed `statechart` bugs, and `watch-pr` running from a read-only package |
| Compaction | Later requests name the skills to load again, also after a second compaction |

They do not judge the work of a real model.

`vendor/` is generated, so do not edit it. To change a pstack file, add a patch to `patches/`. To move to a newer pstack:

```sh
bun scripts/sync-upstream.ts <cursor/plugins checkout> <commit>
```

Tested on macOS and Linux with OpenCode 2.6.0 and 2.7.0.

To release a version:

1. In [CHANGELOG.md](./CHANGELOG.md), rename `Unreleased` to the version and its date, such as `0.3.0 - 2027-01-05`. Set the same version in `package.json`. A version with a hyphen, such as `0.4.0-beta`, becomes a pre-release.
2. Merge that into `main`, then tag the commit on `main`, such as `v0.3.0`, and push the tag. A workflow turns that section into the GitHub release. It fails when the tag is not on `main` or the section is missing.

## License

[MIT](./LICENSE). pstack is by Lauren Tan and cursor-team-kit is by Cursor, both under MIT. See [the notices](./THIRD_PARTY_NOTICES.md).
