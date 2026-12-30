# Changelog

Each version lists what it adds, changes, and fixes. **Breaking** marks a change that can need an edit on your side.

## 0.3.0 - 2026-12-30

### Added

- Presets of models. `~/.config/opencode/opencode2-pstack.jsonc` holds one or more named presets, and `/pstack:preset` chooses one for the current session. `pstack-models.md` still works until that file exists.
- A brief with a `Worktree: <path>` line starts its subagent inside that Git worktree. When the path is wrong or is the main checkout, the subagent does not start, and the parent hears why.
- `demo/`, a small project for trying a checkout with real models.

### Changed

- **Breaking:** every command and skill starts with `pstack:`. `/how` is now `/pstack:how`, and the skill `pstack-how` is now `pstack:how`.
- **Breaking:** the subagents are now `pstack:poteto-agent`, `pstack:comment-sicko`, `pstack:generalPurpose`, and `pstack:generalPurpose-readonly`. Add the prefix where your `opencode.jsonc` or an automation names one.

### Fixed

- `/pstack:statechart` says when TLC or Java is still missing after the install.
- `/pstack:statechart` no longer ends a description at an abbreviation such as "e.g.".
- `watch-pr` keeps its dependency in your cache folder, so it also runs when the package is read-only.

## 0.2.0 - 2026-12-24

The first release: [pstack](https://github.com/cursor/plugins/tree/main/pstack) as a plugin for OpenCode 2.6 or later.

### Added

- 66 skills, each with a command: all 63 from pstack, plus `deslop`, `control-ui`, and `control-cli` from cursor-team-kit.
- The subagents `poteto-agent`, `comment-sicko`, `generalPurpose`, and `generalPurpose-readonly`.
- A model per role, with backups that take over when calls to a model fail.
- `/loop` and Benny on OpenCode's own automations.
- A note after each compaction that names the skills to load again.
