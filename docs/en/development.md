# Develop

[繁體中文](../zh-TW/development.md) · [All documentation](../../README.md#documentation)

```sh
bun install
bun run check
```

`check` runs the type check, the unit tests, and the end-to-end tests. Those start a private OpenCode server with fake providers, so they call no real model and leave your config alone. They also pack the plugin and install it from a local registry. Set `OPENCODE_BIN` to test another OpenCode release.

The end-to-end tests cover:

| Area | What they check |
| --- | --- |
| Install | The packed plugin installs, and every command loads its own skill |
| Sidebar | The terminal draws the `pstack` box from the installed package, and it changes once pstack is in use |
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

1. In [CHANGELOG.md](../../CHANGELOG.md), rename `Unreleased` to the version and its date, such as `0.3.0 - 2027-01-05`. Set the same version in `package.json`. A version with a hyphen, such as `0.4.0-beta`, becomes a pre-release.
2. Merge that into `main`, then tag the commit on `main`, such as `v0.3.0`, and push the tag. A workflow turns that section into the GitHub release. It fails when the tag is not on `main` or the section is missing.
