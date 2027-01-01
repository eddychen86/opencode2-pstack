import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readSettings } from "../../src/settings.ts";
import { durationOf, parseCommand, readTodos, tickTodo } from "../../src/tasks.ts";

const TODOS = `# Todos

- [ ] Before any heading

## Ideas
- [ ] Not yet

## Ready
Some text.
- [ ] First
  with details
  - [ ] a step of the first
- [x] Already done
  its details
* [ ] Second
\`\`\`
## Ready
- [ ] In a code block
\`\`\`

### More that is ready
- [ ] Third

## Done
- [ ] Not this one
`;

test("only open tasks under Ready count, and a tick changes one character", () => {
  const root = mkdtempSync(join(tmpdir(), "tasks-"));
  expect(readTodos(root)).toBeUndefined();
  const file = join(root, "todos.md");
  writeFileSync(file, TODOS);
  const tasks = readTodos(root)!;
  expect(tasks.map(({ title }) => title)).toEqual(["First", "Second", "Third"]);
  expect(tasks[0].body).toBe("with details\n- [ ] a step of the first\n");
  expect(tickTodo(root, tasks[1].id)).toBe(true);
  expect(readFileSync(file, "utf8")).toBe(TODOS.replace("* [ ] Second", "* [x] Second"));
  expect(readTodos(root)!.map(({ id }) => id)).toEqual([tasks[0].id, tasks[2].id]);
  expect(tickTodo(root, "gone")).toBe(false);

  // Another text is another task.
  writeFileSync(file, TODOS.replace("with details", "with other details"));
  expect(readTodos(root)![0].id).not.toBe(tasks[0].id);

  writeFileSync(file, TODOS.replaceAll("\n", "\r\n"));
  expect(readTodos(root)![1].id).toBe(tasks[1].id);
  tickTodo(root, tasks[1].id);
  expect(readFileSync(file, "utf8")).toBe(TODOS.replace("* [ ] Second", "* [x] Second").replaceAll("\n", "\r\n"));
  rmSync(root, { recursive: true });
});

test("the command takes flags first, and gives the rest to the workers", () => {
  expect(parseCommand("")).toEqual({ action: "start", extra: "" });
  expect(parseCommand("--github --for 3h keep it small")).toEqual({ action: "start", source: "github", stopAfter: 3 * 3_600_000, extra: "keep it small" });
  expect(parseCommand("use tabs --github")).toEqual({ action: "start", extra: "use tabs --github" });
  for (const action of ["status", "pause", "resume", "stop"]) expect(parseCommand(action)).toEqual({ action } as never);
  expect(parseCommand("stop --now")).toEqual({ action: "stop", now: true });
  expect(parseCommand("stop using tabs")).toEqual({ action: "start", extra: "stop using tabs" });
  for (const wrong of ["--todo --github", "--linear --jira", "--trello", "--for", "--for soon"]) expect(parseCommand(wrong).action).toBe("wrong");
});

test("durations", () => {
  expect(["3h", "90 minutes", "1h30m", "1.5 hours"].map(durationOf)).toEqual([3, 1.5, 1.5, 1.5].map((hours) => hours * 3_600_000));
  for (const text of ["", "3", "h", "3 days", "in 3h", "0h"]) expect(durationOf(text)).toBeUndefined();
});

test("noodle settings: the project's value wins, and a wrong one is named", () => {
  const read = (...texts: string[]) => readSettings(texts.map((text, index) => ({ name: `file ${index + 1}`, text })));
  expect(read().noodle).toEqual({ source: "todo", label: "pstack:ready", checkEvery: 600_000, maxParallel: 2, maxAwaitingApproval: 5, stopAfter: 28_800_000, linear: {}, jira: { startStatus: "In Progress", doneStatus: "Done" } });
  const both = read('{ "noodle": { "maxParallel": 4, "stopAfter": "2h" } }', '{ "noodle": { "maxParallel": 1 } }');
  expect(both.noodle).toMatchObject({ maxParallel: 1, stopAfter: 7_200_000 });
  expect(both.problems).toEqual([]);
  expect(read('{ "noodle": { "jira": { "project": "SHOP", "doneStatus": "Shipped" } } }', '{ "noodle": { "source": "jira", "jira": { "project": "APP" } } }').noodle).toMatchObject({ source: "jira", jira: { project: "APP", startStatus: "In Progress", doneStatus: "Shipped" } });
  for (const wrong of ['"source": "trello"', '"linear": "ENG"', '"linear": { "team": "my team" }', '"jira": { "team": "ENG" }', '"maxParallel": 0', '"stopAfter": 8', '"checkEvery": "5"', '"label": ""', '"autostart": true']) {
    const { problems } = read(`{ "noodle": { ${wrong} } }`);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toStartWith("file 1");
  }
});
