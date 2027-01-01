# Merge gate

[繁體中文](../zh-TW/merge-gate.md) · [All documentation](../../README.md#documentation)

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
