# Coordinator

[繁體中文](../zh-TW/coordinator.md) · [All documentation](../../README.md#documentation)

For a goal with several tasks, `/pstack:coordinator <goal>` turns the session into an agent that only hands out work. It splits the goal, creates a worktree and starts a worker for each task, has each pull request verified, and reports the state of every task. For one small change, `/pstack:poteto-mode` is faster and cheaper.

- It cannot edit files, commit, push, open a pull request, or merge. Its shell runs only commands that read, `git fetch`, `git worktree add`, and changes to issue labels and state. The plugin stops everything else, so this does not depend on the model. The workers keep their own permissions.
- You merge the pull requests, or tell another session to. `/pstack:review` lists them.
- Its decisions go to `~/.local/share/opencode2-pstack/<project>/<session>/decisions.tsv`. Agents can add rows, and not change them. After a compaction or a restart, the coordinator goes on from there.
- `/pstack:coordinator off` gives the session its agent and model back.
