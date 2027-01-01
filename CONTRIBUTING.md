# Commit and pull request format

These rules apply to every commit and pull request in this repository, whether a person or an agent writes it. They follow pstack's own rules for [opening a PR](vendor/pstack/skills/poteto-mode/playbooks/opening-a-pr.md) and for [technical writing](vendor/pstack/skills/technical-writing/SKILL.md).

## Language

Write commit messages, pull request titles, and pull request bodies in English. Names of people, and text that you quote from the product, stay as they are.

Use plain words and whole sentences. Name the real command, file, or setting. Do not use em dashes or decorative emojis.

## Titles

Commits and pull requests use the same form of title:

```text
type(scope): subject
```

| Type | Use it for |
| --- | --- |
| `feat` | Something new that a user can do or see |
| `fix` | A bug in behavior that already exists |
| `docs` | Documentation only |
| `test` | Tests only |
| `refactor` | Code that changes while its behavior stays the same |
| `ci` | Workflows in `.github/` |
| `chore` | Releases, dependencies, and other upkeep |

- Leave out `(scope)` unless the subject is unclear without it. Most titles here have none.
- Start the subject with a lowercase letter, unless it starts with a name. Do not end it with a period.
- Say what the change does, in 72 characters or fewer.
- Add `!` after the type or scope when users have to change something on their side, as in `feat!: start every command and skill with pstack:`.

Use `fix` only for a bug. The merge gate allows one open `fix:` pull request per issue, and a verified one starts a search for the same mistake. In a `fix:` title, `#12` counts as the issue that the pull request fixes, so do not put another number there.

| Instead of | Write |
| --- | --- |
| `Update README` | `docs: explain how to update the plugin` |
| `fix: fixed some worktree bugs.` | `fix: accept only a linked worktree on a brief's Worktree: line` |
| `feat: improve tests` | `test: wait for the mistake search to start` |

## Commits

One commit holds one change that works by itself. Keep unrelated changes in separate commits.

Put a blank line after the title, then a body that says why the change is needed or what a reader cannot see in the diff. Use one to three short paragraphs, and wrap lines at 72 characters. Leave the body out when the title says everything.

Footers come last, after a blank line:

- `BREAKING CHANGE:` says what users have to change. Every title with `!` needs it.
- `Fixes #12` names an issue that the commit closes.
- Attribution lines, such as `Co-Authored-By:`, come at the very end.

A good message:

```text
test: wait for the mistake search to start

The scout's session shows up before its first prompt is sent. On a slow
machine, the test saw an idle session and looked for a model call that
had not happened yet.

Co-Authored-By: Name <name@example.com>
```

A bad message, because it repeats the diff and gives no reason:

```text
test: update test

Changed prevention.test.ts. Added a wait. Also fixed a typo in README.
```

## Pull requests

The title describes the whole pull request. With one commit, use that commit's title.

The body is a briefing that a reviewer can read in one minute, in 40 lines or fewer without the attribution lines. Use these headings in this order, and drop the ones that have nothing to say:

| Heading | What it says |
| --- | --- |
| `## Why` | The problem, or what the user can do now. Name the pull request below this one if they are stacked. |
| `## What changed` | The changes in behavior, most important first. Do not list files. |
| `## Scope` | What this pull request leaves out on purpose |
| `## Tradeoffs` | Options you rejected, only when a reviewer would ask about them |
| `## Blast Radius` | What else can be affected, known limits, and what users have to change |
| `## Verification` | What you ran and its result, and what was not tested |

- Always keep `## Verification`. Write "Not tested:" before anything you did not check, and say when a test used a stand-in for a real service.
- Put `Fixes #12` under `## Why` when the pull request closes an issue. Do not write "fixes", "closes", or "resolves" before the number of any other issue.
- Link to logs, long tables, and run histories. Do not paste them.
- Update the body when later commits make it wrong.

A good body:

```markdown
## Why

`watch-pr` installed its dependency into the package folder, so it failed when that folder was read-only. Fixes #12.

## What changed

- The dependency now goes to the user's cache.
- `watch-pr` installs it again when the cache is empty.

## Verification

- `bun run check` passes on OpenCode 2.6.0 and 2.7.0.
- Not tested: Windows.
```

A bad body, because it gives no reason, lists files, and makes a claim without a result:

```markdown
Updated `watch-pr.ts` and `cache.ts`. Everything should work now.
```

## Attribution lines

Some tools require lines of their own. Keep them exactly as the tool gives them:

- Lines that must come first, such as an HTML comment and a "Requested by" line, go above `## Why`.
- Lines that must come last, such as "Generated with", go below the last section.
