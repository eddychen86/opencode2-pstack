# opencode2-pstack

[繁體中文](./README.zh-TW.md)

[pstack](https://github.com/cursor/plugins/tree/main/pstack) for OpenCode v2: its skills, subagents, and automations, with a model per role and automatic fallback to a backup model.

This is an unofficial port. It is not made or endorsed by Cursor, by pstack's author, or by OpenCode.

## Install

Needs OpenCode 2.6 or later.

```sh
opencode plugin add github:eddychen86/opencode2-pstack
```

> [!IMPORTANT]
> **We recommend that you do not use this plugin together with [oh-my-opencode-slim](https://github.com/alvinunreal/oh-my-opencode-slim) (OMO Slim).** Both hand out work to their own subagents, choose the models for them, and add a panel to the sidebar, so their instructions and settings can get in each other's way. Using both at once has not been tested. Turn one off before you use the other.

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

## Quick start

1. Type `/pstack:poteto-mode` with a task. It picks a playbook, and works through it with checks.
2. Type `/pstack:poteto-help` to ask which skill fits.
3. Run `/pstack:setup-pstack` when you want to choose [the model for each role](./docs/en/models.md). Without it, the plugin uses pstack's default models that you have, and your session's model for the rest.

Every command, skill, and subagent of this plugin starts with `pstack:`, such as `/pstack:how`, so none of them replaces or mixes with yours. Type `/pstack:` to find the commands. To attach a skill inside a prompt, type `@pstack:<name>`. pstack's own texts, such as [the guide](./vendor/pstack/docs/guide), leave out the prefix: their `/how` is `/pstack:how` here.

Do not load this plugin next to another copy of pstack.

## Features

### Skills

66 skills, each with a command: all 63 from pstack, plus `deslop`, `control-ui`, and `control-cli` from cursor-team-kit. [See the list](./docs/en/skills.md).

### Models and backups

Choose a model and an effort for each role, in presets that you switch with `/pstack:preset`. When calls to a model fail, the same session goes on with its backup. The sidebar shows the preset, which roles are at work, and the model that each task really uses. [Set up your models](./docs/en/models.md).

### Merge gate

In a pstack session, an agent can merge a pull request only after another agent has verified it, with evidence. Changes to sensitive files also need your approval. Changes to a user interface come with a recording where that is possible, and you can turn on random UI testing with Bombadil, or stop changes that add lint violations. [How the gate works, and its settings](./docs/en/merge-gate.md).

### Repeated mistakes

After a bug fix, the plugin searches for the same mistake elsewhere, and opens a pull request that makes it impossible. [How it works, and its settings](./docs/en/repeated-mistakes.md).

### Weekly report

When you turn it on, the plugin writes down once a week how the pull requests went, such as how many were reverted. Only you see it, not the agents. [What is in it](./docs/en/weekly-report.md).

### Coordinator

`/pstack:coordinator <goal>` turns the session into the agent `pstack:coordinator`, which hands out work and changes nothing itself. [What it can do](./docs/en/coordinator.md).

### Noodle mode

> [!WARNING]
> **Noodle mode is a beta that still has to be tested.** It may not work for you, above all with Linear and Jira, which were only tested against simulated servers so far. Try it on a small task first, and [report what goes wrong](https://github.com/eddychen86/opencode2-pstack/issues).

Noodle mode works through your list of ready tasks by itself, up to verified pull requests that you merge. It is off until you type `/pstack:noodle-mode`. [How to use it](./docs/en/noodle-mode.md).

Each source has its own setup and settings example: [`todos.md`](./docs/en/noodle-mode.md#todosmd), [GitHub Issues](./docs/en/noodle-mode.md#github-issues), [Linear](./docs/en/noodle-mode.md#linear), and [Jira](./docs/en/noodle-mode.md#jira).

### How it works

Cursor-only features are rebuilt from OpenCode's own parts where that works, and skipped with a one-line note where it does not. [See how, with diagrams](./docs/en/how-it-works.md).

- `/pstack:loop` and Benny on OpenCode's own automations.
- [An adapter](./docs/adapter.md) that maps Cursor's names to OpenCode's. It joins the instructions only in sessions that use pstack.
- A note after each compaction that names the skills to load again, so a long run stays in poteto-mode.
- The subagents `pstack:poteto-agent`, `pstack:verifier`, `pstack:mistake-scout`, `pstack:comment-sicko`, `pstack:generalPurpose`, and `pstack:generalPurpose-readonly`.

The plugin lets agents reach its own folder without a permission prompt. Its own subagents cannot ask you questions, and the read-only one and the verifier cannot edit files or start subagents. It changes no other permission.

## Documentation

| Page | What is in it |
| --- | --- |
| [Skills](./docs/en/skills.md) | Every command, and what it does |
| [Models and backups](./docs/en/models.md) | Presets, roles, and what happens when a model fails |
| [Merge gate](./docs/en/merge-gate.md) | Verdicts, evidence, approvals, and settings |
| [Repeated mistakes](./docs/en/repeated-mistakes.md) | The search after a bug fix, the guard, and settings |
| [Weekly report](./docs/en/weekly-report.md) | What it counts, and how to turn it on |
| [Coordinator](./docs/en/coordinator.md) | Handing a goal with several tasks to workers |
| [Noodle mode](./docs/en/noodle-mode.md) | Usage, and the settings for `todos.md`, GitHub, Linear, and Jira |
| [How it works](./docs/en/how-it-works.md) | From Cursor's names to OpenCode's, with diagrams |
| [Develop](./docs/en/development.md) | Tests, updates from pstack, and releases |
| [Changelog](./CHANGELOG.md) | What each version adds, changes, and fixes |

## Thanks

Some ideas and two fixes come from [pstack-claude](https://github.com/michael-denyer/pstack-claude) by Michael Denyer: the check that a subagent is in its worktree, the prefix on subagents, the `statechart` fixes, and the cache for `watch-pr`. [The notices](./THIRD_PARTY_NOTICES.md) list the code.

## License

[MIT](./LICENSE). pstack is by Lauren Tan and cursor-team-kit is by Cursor, both under MIT. See [the notices](./THIRD_PARTY_NOTICES.md).
