# Skills

[繁體中文](../zh-TW/skills.md) · [All documentation](../../README.md#documentation)

## Start

| Command | What it does |
| --- | --- |
| `/pstack:poteto-mode` | Picks a playbook for your task and works through it with checks |
| `/pstack:poteto-help` | Answers questions about pstack and points to the right skill |
| `/pstack:setup-pstack` | Chooses the model and effort for each role |
| `/pstack:preset` | Chooses which preset of models this session uses |
| `/pstack:figure-it-out` | Designs a playbook for large work that no other one fits |

## Understand

| Command | What it does |
| --- | --- |
| `/pstack:how` | Explains how code works, and where new code belongs |
| `/pstack:why` | Finds the reasons and history behind a decision, with sources |
| `/pstack:teach` | Combines `how` and `why` into one plain explanation |
| `/pstack:recall` | Rebuilds your recent context from sessions and live state |
| `/pstack:ketchup` | Shows what changed since your last message, and what waits for you |
| `/pstack:ketchup-video` | The same, with a short subtitled video |
| `/pstack:bro` | Says the last message again in plain words |
| `/pstack:in-your-own-words` | Says back what it thinks your goal and problem are |

## Shape and design

| Command | What it does |
| --- | --- |
| `/pstack:sharpen` | Makes a task deeper, not bigger, and rewrites the prompt |
| `/pstack:reframe` | Teaches the expert words for your idea, and rewrites it with them |
| `/pstack:architect` | Sketches types, signatures, and modules before code |
| `/pstack:arena` | Runs several attempts at one task and merges the best parts |

## Test and review

| Command | What it does |
| --- | --- |
| `/pstack:interrogate` | Has several models try to break a change or a design |
| `/pstack:blast-radius` | Finds what a change could break elsewhere, by running real code |
| `/pstack:tdd` | Writes the failing test first |
| `/pstack:evidence` | Shows a pull request's state, its verdict, and where the evidence is |
| `/pstack:review` | Lists the pull requests that wait for you, and what happened since you last looked. Also names the newest [weekly report](./weekly-report.md) |
| `/pstack:approve` | Approves a pull request that touches sensitive files |
| `/pstack:skip-gate` | Lets one pull request merge without a verdict |
| `/pstack:benchmark-checklist` | Checks a performance measurement before you trust it |
| `/pstack:create-verification-skill` | Writes a project skill that drives your app as a user does |
| `/pstack:maintain-verification-skill` | Keeps that skill in line with the app |
| `/pstack:create-formal-verification-skill` | Writes a project skill that formally verifies the riskiest code |
| `/pstack:maintain-formal-verification-skill` | Keeps that verification in line with the code |
| `/pstack:statechart` | Checks a TLA+ model or a Lean 4 proof, and draws it |

## Run more at once, or for longer

| Command | What it does |
| --- | --- |
| `/pstack:coordinator` | Turns this session into a coordinator that hands a goal to workers |
| `/pstack:noodle-mode` | Takes ready tasks from `todos.md`, GitHub, Linear, or Jira by itself, up to verified pull requests (beta) |
| `/pstack:swarm` | Splits work over parallel subagents and returns one report |
| `/pstack:show-me-your-work` | Logs each decision with its evidence, for you to review later |
| `/pstack:loop` | Repeats a prompt on an interval until its check passes |

## Write and clean up

| Command | What it does |
| --- | --- |
| `/pstack:unslop` | Removes AI habits from any writing |
| `/pstack:technical-writing` | Applies a technical writing standard to docs |
| `/pstack:no-comments` | Removes needless code comments |
| `/pstack:no-prose` | Replaces written rules for agents with code, types, lints, and tests |
| `/pstack:typescript-best-practices` | Guides work on TypeScript files |
| `/pstack:deslop` | Cleans AI habits out of a diff |

## Learn from sessions

| Command | What it does |
| --- | --- |
| `/pstack:reflect` | Turns lessons from this session into skill edits |
| `/pstack:correct` | Finds repeated agent mistakes in a repository and makes them impossible |
| `/pstack:automate-me` | Writes a personal skill from the way you work |

## Control apps and automate

| Command | What it does |
| --- | --- |
| `/pstack:control-ui` | Drives and inspects a web, IDE, or Electron UI |
| `/pstack:control-cli` | Drives and profiles an interactive CLI or TUI |
| `/pstack:make-bot-ui` | Builds a local page whose buttons wake an agent session |
| `/pstack:setup-benny` | Sets up Benny, which triages and reproduces Slack bug reports |
| `/pstack:triage-issue-reports` | Benny's triage step, run by its automation |
| `/pstack:reproduce-and-fix-issues` | Benny's repro step, run by its automation |

Another 24 commands start with `/pstack:principle-`, such as `/pstack:principle-fix-root-causes`. Other skills load them when they need one. [The guide](../../vendor/pstack/docs/guide/08-principles.md) explains each.
