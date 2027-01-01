# Changelog

Each version lists what it adds, changes, and fixes. **Breaking** marks a change that can need an edit on your side.

## Unreleased

### Fixed

- A `Worktree:` line that holds more than the path no longer fails with `ENAMETOOLONG`. The agent is told that the line holds only the path.

## 0.5.0-beta - 2027-01-01

**This is a beta.** Two parts have not been tried against the real services yet:

- Noodle mode still has to be tested, and it may not work for you. Issues from Linear and Jira were only tested against simulated servers.
- The merge gate, the rerun of failed checks, and the weekly report were only tested with a stand-in for `gh`, not on a real GitHub repository.

**When you update:** the verifier now records changes to user interfaces by default, which takes it longer. A missing recording does not stop a merge when the verifier gives a reason. Set `gate.uiRecording` to `false` to turn this off. Your models file works as before.

### Added

- Recordings of user interfaces. The verifier records a change to a user interface with Playwright. When it cannot, a screenshot or a log is enough, and `/pstack:evidence` and `/pstack:review` show why there is no recording. A change to a page, a style, or a component always counts as one; for other files, the verifier decides. `gate.uiRecording: false` turns this off. Noodle mode still needs a recording.
- Random UI testing with [Bombadil](https://github.com/antithesishq/bombadil), off by default. With `gate.bombadil: true`, the verifier also runs it for two minutes and reports what it found. A finding never stops a merge. [How both work](https://github.com/eddychen86/opencode2-pstack/blob/main/docs/en/merge-gate.md#user-interfaces).
- Lint violations must not increase, off by default. With `gate.noNewLintViolations: true`, a change that adds violations, or turns a rule off without a reason, does not pass. One that weakens the rules needs `/pstack:approve`. [How it works](https://github.com/eddychen86/opencode2-pstack/blob/main/docs/en/merge-gate.md#lint-violations-must-not-increase).
- A weekly report about pull requests, off by default. With `report.weekly: true`, the plugin writes a file with how many were merged, verified, and reverted, and how long they waited for you. No model call is needed, and no agent is shown the numbers. [What is in it](https://github.com/eddychen86/opencode2-pstack/blob/main/docs/en/weekly-report.md).
- A colored `pstack` box in the terminal's sidebar. It shows whether pstack is in use in the session, the preset, and the roles. A role at work lists its tasks, each with the model that it really uses, also after a move to a backup. Problems in the models file show there too. Click the preset to change it. [What each line says](https://github.com/eddychen86/opencode2-pstack/blob/main/docs/en/models.md#see-it-in-the-sidebar).

### Changed

- The plugin fills in the model and the effort of a subagent from the preset. The agent names only the role, so it can no longer copy them wrongly. A model that you ask for in a task still wins. [Which model a subagent gets](https://github.com/eddychen86/opencode2-pstack/blob/main/docs/en/models.md#which-model-a-subagent-gets).

## 0.4.0-beta - 2027-01-01

**This is a beta. Noodle mode still has to be tested, and it may not work for you.** Linear and Jira were only tested against simulated servers so far. Everything else below can be used without noodle mode, which stays off until you start it.

### Added

- Noodle mode (beta). `/pstack:noodle-mode` takes ready tasks one after the other, and brings each one to a verified pull request that only you merge. The tasks come from `todos.md`, or from issues with a label in GitHub (`--github`), Linear (`--linear`), or Jira Cloud (`--jira`). Linear and Jira go through the MCP servers that you signed in to in OpenCode, so they need no API key. [How to use it, and the settings for each source](https://github.com/eddychen86/opencode2-pstack/blob/main/docs/en/noodle-mode.md).
- Repeated mistakes become impossible. After a `fix:` pull request passes, `pstack:mistake-scout` looks for the same mistake elsewhere. Once it has happened twice, a worker opens a separate pull request with a guard, and you decide on it. `prevention.afterBugFix` can be `"pr"`, `"record"`, or `"off"`, and `prevention.weeklyScan` adds a weekly look at recent commits.
- A coordinator. `/pstack:coordinator <goal>` turns the session into `pstack:coordinator`, which splits the goal, starts a worker in its own worktree for each task, has the result verified, and reports. It cannot edit files, commit, push, or merge. `/pstack:coordinator off` goes back. The role `coordinator` in a preset sets its model.
- A decision log that agents can only add to, outside the repository, at `~/.local/share/opencode2-pstack/<project>/<session>/decisions.tsv`.
- A merge gate. In a pstack session, `gh pr merge` goes through only after the new subagent `pstack:verifier` has recorded a pass, with evidence, on the code as it is now. The gate also stops `--auto`, `--admin`, and a push to the default branch. Set `gate.merge` to `"warn"` or `"off"` to change that.
- Sensitive changes wait for the user. A pull request that touches sign-in, payment, secrets, workflows, or `.opencode/` merges only after `/pstack:approve`. `gate.sensitivePaths` adds paths.
- Failed or running checks stop a merge, and an agent can run the checks of a commit again only once (`gate.ciReruns`).
- A second `fix:` pull request for the same issue is stopped (`gate.onePrPerBug`).
- `/pstack:review` lists the pull requests that wait for you, and what happened since you last looked.
- `/pstack:evidence` shows a pull request's state and verdict, and `/pstack:skip-gate` lets one through.
- `.opencode/opencode2-pstack.jsonc` holds the `gate` settings of one project.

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
