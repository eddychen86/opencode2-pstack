# Merge gate

[繁體中文](../zh-TW/merge-gate.md) · [All documentation](../../README.md#documentation)

In a session that uses pstack, an agent cannot merge its own unchecked work. The plugin stops `gh pr merge` until `pstack:verifier`, an agent that did not write the code, has run the change and recorded a pass with evidence.

- The verdict belongs to the code as it was. New code needs a new verdict. A rebase that changes nothing keeps it, once the checks on GitHub pass again.
- Failed checks stop a merge too. When GitHub requires some of them, only those count. An agent can run the checks of a commit again once, not until they pass.
- A pass needs a file as evidence: a recording or a screenshot for a user interface, a terminal log for a command line, and test output for the rest. A linter alone does not count.
- The verifier records a change to a user interface, and can also test it with Bombadil. [How that works](#user-interfaces).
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
    "uiDriver": "playwright", // or "browse", for the OpenCode Browse extension
    "uiRecording": true, // false asks for no recording
    "bombadil": false, // true also tests user interfaces with Bombadil
    "noNewLintViolations": false // true fails a change that adds lint violations
  }
}
```

The built-in sensitive paths are those that contain `auth`, `login`, `session`, `permission`, `payment`, `billing`, `checkout`, or `secrets`, and `.env*`, `.github/workflows/`, and `.opencode/`. In your own file, an entry such as `"!session"` takes a built-in one away. A project's file cannot. The verifier can mark other changes as sensitive, and no agent can take that mark back.

## User interfaces

**Recordings are on by default, and never required.** When a change touches a user interface, the verifier uses it in a browser and records that, so you can watch what it does instead of reading the code. It takes the project's own Playwright or Cypress setup, or installs Playwright outside the repository. When it cannot record, a screenshot is enough, or a log of its tests on a computer without a browser, and `/pstack:evidence` and `/pstack:review` show you why there is no recording. The plugin looks at the changed files, such as `.html`, `.css`, `.vue`, and `.tsx`, so a verifier cannot skip this by calling the change something else. Set `gate.uiRecording` to `false` to stop asking for recordings. [Noodle mode](./noodle-mode.md) is stricter: it works while you are away, so a user interface always needs a recording there, whatever this setting says.

**[Bombadil](https://github.com/antithesishq/bombadil) is off by default.** It clicks and types at random to find what nobody thought of, such as an error after an unusual order of clicks. Set `gate.bombadil` to `true` to use it. After its own checks, the verifier then runs Bombadil for two minutes, and tells you what it found. It only reports: a finding never fails the verdict and never stops a merge. Before you turn it on:

- It submits forms and deletes data at random. The verifier is told to run it only against a local copy of the app, so make sure that your local setup is not connected to real data.
- The verifier uses the project's own Bombadil and rules when it has them. Otherwise it downloads Bombadil into a folder outside the repository, and uses the built-in rules, such as "no uncaught errors". Chrome or Chromium has to be installed.
- No finding does not mean that there is no bug.

Recordings and traces can show what was on the screen. Like all evidence, they stay on your machine.

## Lint violations must not increase

This is off by default. Set `gate.noNewLintViolations` to `true`, and the verifier runs the project's own linter on the code before and after the change. The change does not pass when:

- the linter counts more errors and warnings than before, or
- a comment in the change turns a rule off without giving a reason.

Old violations do not stop anything, so you can turn it on in a project that has many. A change that removes or loosens a rule needs your `/pstack:approve`. In a project without a linter nothing is checked, and `/pstack:evidence` says so. The verifier reports the counts, and the plugin compares them. New rules come from [repeated mistakes](./repeated-mistakes.md): there is no target for their number, because rules that are written to reach a number only add noise.

## Limits

What it cannot do: it knows that the evidence exists and has not changed, not that it is true, so look at it for changes that matter. An agent that hides a merge inside a script can get past it. To close that, require passing checks on GitHub too. It covers GitHub only, and it needs `gh`, signed in.
