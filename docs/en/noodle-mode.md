# Noodle mode

[繁體中文](../zh-TW/noodle-mode.md) · [All documentation](../../README.md#documentation)

> [!WARNING]
> **Noodle mode is a beta that still has to be tested.** It may not work for you, above all with Linear and Jira, which were only tested against simulated servers so far. Try it on a small task first, and [report what goes wrong](https://github.com/eddychen86/opencode2-pstack/issues).

Noodle mode works through a list of tasks while you are away. For each task the plugin creates a branch and a worktree, starts a worker, and has another agent verify the result. You only merge. It is off until you start it, and nothing starts it by itself.

## Use it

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
- The session is a [coordinator](./coordinator.md) until the mode stops. While it runs, no agent in the project can merge, whatever `gate.merge` says, and a user interface needs a recording as evidence, also when `gate.uiRecording` is `false`.
- It makes no model call while nothing is ready. After a restart of OpenCode it goes on once OpenCode opens the project again.

## Sources and their settings

Put the settings into `.opencode/opencode2-pstack.jsonc` in the project. Your own file, `~/.config/opencode/opencode2-pstack.jsonc`, works too, and the project's values win. You need only the block of your source.

### `todos.md`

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

### GitHub Issues

```jsonc
{
  "noodle": {
    "source": "github",
    "label": "pstack:ready"
  }
}
```

Sign in with `gh auth login`, and create the label `pstack:ready` in the repository.

### Linear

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

### Jira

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

### Issues in GitHub, Linear, and Jira

Write into the issue what to build and when it is done, then give it the label `pstack:ready`. The plugin takes the most urgent one first, and shows the progress:

| Step | Label | Linear and Jira |
| --- | --- | --- |
| In development | `pstack:in-progress` | The issue moves to the started state |
| Being verified | `pstack:verifying` | |
| Waits for your merge | `pstack:awaiting-approval` | The issue links to the pull request |
| Blocked | `pstack:blocked` | A comment says why |
| Merged | none | The issue moves to the done state |

An issue whose text was edited after it got the label waits until you set the label again, so agents only work on what you have read.

## All settings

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
