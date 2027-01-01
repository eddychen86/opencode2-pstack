# Repeated mistakes

[繁體中文](../zh-TW/repeated-mistakes.md) · [All documentation](../../README.md#documentation)

Agents copy what they find in a repository, mistakes included. After a pull request titled `fix:` passes its [verification](./merge-gate.md), the plugin does this in the background:

1. `pstack:mistake-scout`, which can only read, names the mistake and searches the whole repository for it. Every place it reports has a file and a line, and the plugin checks that the line exists.
2. The result goes into `~/.local/share/opencode2-pstack/<project>/mistakes.tsv`, which counts across sessions. The bug itself counts as one. When you correct an agent, it should note that there too, but nothing forces it to.
3. From two on, a worker opens a separate pull request on a `prevent/` branch. It fixes the other places, and adds the strongest guard that fits: architecture, types, a lint, a test, or a document as the last choice. It shows that the guard fails on the old code.
4. You decide on that pull request. An agent can merge it only after your `/pstack:approve`. When you close it, the plugin does not propose the same guard again.

A project has one open guard at a time, and the next one waits. While the bug fix is open, the guard's pull request goes on top of it. Whether two places are the same mistake is a model's judgment, so check the list in the pull request. Each bug fix costs one more agent, and a guard costs two.

The settings go into the same two files as those of [the merge gate](./merge-gate.md):

```jsonc
{
  "prevention": {
    "afterBugFix": "pr", // "record" only searches and counts, "off" does nothing
    "weeklyScan": false // true: once a week, also look through new commits and reviews
  }
}
```

The weekly look runs only while OpenCode runs with the project open, and only when there are new commits.
