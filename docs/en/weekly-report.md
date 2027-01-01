# Weekly report

[繁體中文](../zh-TW/weekly-report.md) · [All documentation](../../README.md#documentation)

Once a week, the plugin can write a short report about the project's pull requests, so that you can see whether the work holds up. It is off by default, and comes from `gh` and Git without a model call.

| Line | What it tells you |
| --- | --- |
| Merged | How many pull requests were merged in the last seven days |
| Merged after a verifier passed them | How many of those had a pass from [the merge gate](./merge-gate.md). The report lists the others |
| Passed their first verification | How often the first attempt was good enough |
| From the last verdict to the merge, median | How long finished work waits for you |
| Reverted within 14 days | How often merged work was taken back. It looks at the week whose 14 days are over, and lists what was reverted |

Turn it on in `~/.config/opencode/opencode2-pstack.jsonc`, or for one project in `.opencode/opencode2-pstack.jsonc`:

```jsonc
{
  "report": {
    "weekly": true
  }
}
```

The reports are in `~/.local/share/opencode2-pstack/<project>/reports/`, and `/pstack:review` shows where the newest one is.

**The numbers are for you, not for the agents.** The plugin never puts them into a session, and sets no target. An agent that works for more pull requests splits its work into pieces that help nobody, so the report only describes what happened.

## Limits

- It is written only while OpenCode runs with the project open, and only for a project on GitHub.
- Only verdicts from this computer count.
- A revert counts when it names the pull request, as GitHub's **Revert** button does, or the commit, as `git revert` does.
