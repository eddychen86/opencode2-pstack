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

Type `/poteto-mode` with a task, or `/poteto-help` to ask what fits.

### When a name is taken

A pstack skill never replaces one of yours, because its ID is always `pstack-<name>`. Commands keep the short name, such as `/how`. When another skill or command already has that name, pstack's becomes `/pstack-<name>`, and it changes back when the other one is gone. To attach a skill inside a prompt, type `@pstack-<name>`.

Do not load this plugin next to another copy of pstack.

## What you get

- 66 skills, each with a command: all 63 from pstack, plus `deslop`, `control-ui`, and `control-cli` from cursor-team-kit. [See the list](#skills).
- The subagents `poteto-agent`, `comment-sicko`, `generalPurpose`, and `generalPurpose-readonly`.
- `/loop` and Benny on OpenCode's own automations.
- [An adapter](./docs/adapter.md) that maps Cursor's names to OpenCode's. It joins the instructions only in sessions that use pstack.
- A note after each compaction that names the skills to load again, so a long run stays in poteto-mode.

Steps that need a Cursor-only feature, such as Bugbot or cloud agents, are skipped with a one-line note.

The plugin lets agents reach its own folder without a permission prompt. Its own subagents cannot ask you questions, and the read-only one cannot edit files or start subagents. It changes no other permission.

## Skills

### Start

| Command | What it does |
| --- | --- |
| `/poteto-mode` | Picks a playbook for your task and works through it with checks |
| `/poteto-help` | Answers questions about pstack and points to the right skill |
| `/setup-pstack` | Chooses the model and effort for each role |
| `/figure-it-out` | Designs a playbook for large work that no other one fits |

### Understand

| Command | What it does |
| --- | --- |
| `/how` | Explains how code works, and where new code belongs |
| `/why` | Finds the reasons and history behind a decision, with sources |
| `/teach` | Combines `how` and `why` into one plain explanation |
| `/recall` | Rebuilds your recent context from sessions and live state |
| `/ketchup` | Shows what changed since your last message, and what waits for you |
| `/ketchup-video` | The same, with a short subtitled video |
| `/bro` | Says the last message again in plain words |
| `/in-your-own-words` | Says back what it thinks your goal and problem are |

### Shape and design

| Command | What it does |
| --- | --- |
| `/sharpen` | Makes a task deeper, not bigger, and rewrites the prompt |
| `/reframe` | Teaches the expert words for your idea, and rewrites it with them |
| `/architect` | Sketches types, signatures, and modules before code |
| `/arena` | Runs several attempts at one task and merges the best parts |

### Test and review

| Command | What it does |
| --- | --- |
| `/interrogate` | Has several models try to break a change or a design |
| `/blast-radius` | Finds what a change could break elsewhere, by running real code |
| `/tdd` | Writes the failing test first |
| `/benchmark-checklist` | Checks a performance measurement before you trust it |
| `/create-verification-skill` | Writes a project skill that drives your app as a user does |
| `/maintain-verification-skill` | Keeps that skill in line with the app |
| `/create-formal-verification-skill` | Writes a project skill that formally verifies the riskiest code |
| `/maintain-formal-verification-skill` | Keeps that verification in line with the code |
| `/statechart` | Checks a TLA+ model or a Lean 4 proof, and draws it |

### Run more at once, or for longer

| Command | What it does |
| --- | --- |
| `/swarm` | Splits work over parallel subagents and returns one report |
| `/show-me-your-work` | Logs each decision with its evidence, for you to review later |
| `/loop` | Repeats a prompt on an interval until its check passes |

### Write and clean up

| Command | What it does |
| --- | --- |
| `/unslop` | Removes AI habits from any writing |
| `/technical-writing` | Applies a technical writing standard to docs |
| `/no-comments` | Removes needless code comments |
| `/no-prose` | Replaces written rules for agents with code, types, lints, and tests |
| `/typescript-best-practices` | Guides work on TypeScript files |
| `/deslop` | Cleans AI habits out of a diff |

### Learn from sessions

| Command | What it does |
| --- | --- |
| `/reflect` | Turns lessons from this session into skill edits |
| `/correct` | Finds repeated agent mistakes in a repository and makes them impossible |
| `/automate-me` | Writes a personal skill from the way you work |

### Control apps and automate

| Command | What it does |
| --- | --- |
| `/control-ui` | Drives and inspects a web, IDE, or Electron UI |
| `/control-cli` | Drives and profiles an interactive CLI or TUI |
| `/make-bot-ui` | Builds a local page whose buttons wake an agent session |
| `/setup-benny` | Sets up Benny, which triages and reproduces Slack bug reports |
| `/triage-issue-reports` | Benny's triage step, run by its automation |
| `/reproduce-and-fix-issues` | Benny's repro step, run by its automation |

Another 24 commands start with `/principle-`, such as `/principle-fix-root-causes`. Other skills load them when they need one. [The guide](./vendor/pstack/docs/guide/08-principles.md) explains each.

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

The end-to-end tests cover:

| Area | What they check |
| --- | --- |
| Install | The packed plugin installs, and every command loads its own skill |
| Backups | 15 cases, such as a login error, a rate limit, a broken stream, a cancelled run, and a main session |
| Names | Your skills and commands stay yours, also when you add or remove one while OpenCode runs |
| Compaction | Later requests name the skills to load again, also after a second compaction |

They do not judge the work of a real model.

`vendor/` is generated, so do not edit it. To change a pstack file, add a patch to `patches/`. To move to a newer pstack:

```sh
bun scripts/sync-upstream.ts <cursor/plugins checkout> <commit>
```

Tested on macOS and Linux with OpenCode 2.6.0 and 2.6.7.

## License

[MIT](./LICENSE). pstack is by Lauren Tan and cursor-team-kit is by Cursor, both under MIT. See [the notices](./THIRD_PARTY_NOTICES.md).
