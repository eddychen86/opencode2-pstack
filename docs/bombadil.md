# Bombadil

The user turned Bombadil on. It clicks and types at random, and reports what breaks. Run it once for a change to a web page or to a full-screen terminal program, after your own checks. It never decides your result: what it finds goes into `bombadil`, and the user judges it.

## Before you run it

- It submits forms and deletes things. Use only a local copy of the app with data that can be thrown away. Never point it at a shared, staging, or production address, or at an app that is connected to one. When you have no such copy, do not run it, and say so.
- Use the project's own Bombadil and its specification file when it has them. Otherwise install `@antithesishq/bombadil@0.9.0` with npm in a folder outside the repository, and use its default rules. Never add it to the project.
- It needs Chrome or Chromium on the `PATH`. When that or the install fails, say so, and go on without it.

## Run it

```sh
bombadil browser fuzz --headless --time-limit-fuzz 2m --output-path <folder>/bombadil.bin <local address> [specification.ts] > <folder>/bombadil.log 2>&1
```

Give the shell call at least four minutes. The log is long, so read only its end.

| Exit code | Meaning |
| --- | --- |
| 0 | No rule was broken |
| 2 | A rule was broken. The end of the log names the rule and the runs, and `bombadil.bin` of run 1 is `bombadil-1.bin` |
| other | It did not run properly. Say so, and do not call it a finding |

For a terminal program, use `bombadil terminal fuzz ... -- <program>`. There, a broken rule and an error can share an exit code, so read the log.

For each broken rule, `bombadil trace <folder>/bombadil-1.bin` lists the steps that led to it. Run the base in the same way, or replay the trace on it with `bombadil browser test --headless --reproduce <trace> <address>`, to see whether the bug was there before. A replay can go another way, so say when you could not tell.

## Hand it in

- `bombadil`: each broken rule, the shortest steps you saw, and whether the base breaks it too. Or `No rule was broken in 2 minutes.` Or why it did not run.
- Evidence of the type `bombadil`: the log, and one trace for each broken rule. Both can hold screenshots and typed text, so they stay on this machine like the rest.
- Do not choose `FAIL` because of a finding. When your own checks pass, the result is `PASS+NOTES`.
