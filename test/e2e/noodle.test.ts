// Checks noodle mode from the command to the merge, with fake workers. A fake `gh` keeps pull requests and issues in files.
import { afterAll, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { $ } from "bun";
import { startMock } from "./mock.ts";
import { createHome, PACKAGE, startOpenCode, until } from "./opencode.ts";

const out = mkdtempSync(join(tmpdir(), "opencode2-pstack-noodle-"));
writeFileSync(join(out, "evidence.txt"), "12 pass\n");
afterAll(() => rmSync(out, { recursive: true, force: true }));

const git = (cwd: string, ...args: string[]) => $`git -c user.name=t -c user.email=t@t ${args}`.cwd(cwd).quiet().text().then((text) => text.trim());

const STATE = `#!/usr/bin/env bun
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
const home = process.env.HOME;
const git = (...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { encoding: "utf8" }).trim();
const read = (name) => JSON.parse(readFileSync(home + "/" + name, "utf8"));
const write = (name, value) => writeFileSync(home + "/" + name, JSON.stringify(value));
`;
/** Commits one file, and opens a pull request when the project has a remote. */
const WORK = `${STATE}
appendFileSync(home + "/work.log", "+\\n");
await Bun.sleep(1500);
const branch = git("branch", "--show-current");
const name = branch.replaceAll("/", "-") + ".txt";
writeFileSync(name, (existsSync(name) ? readFileSync(name, "utf8") : "") + "work\\n");
git("add", ".");
git("commit", "-qm", "feat: " + branch);
if (git("remote")) {
  const prs = read("prs.json");
  const number = Object.values(prs).find((pr) => pr.headRefName === branch)?.number ?? Object.keys(prs).length + 100;
  git("push", "-qf", "origin", "HEAD:refs/pull/" + number + "/head", "HEAD");
  prs[number] = { number, url: "https://github.com/o/r/pull/" + number, title: branch, state: "OPEN", headRefOid: git("rev-parse", "HEAD"), headRefName: branch, isCrossRepository: false, baseRefName: "main", body: "", statusCheckRollup: [], mergeable: "MERGEABLE" };
  write("prs.json", prs);
}
appendFileSync(home + "/work.log", "-\\n");
`;
const GH = `${STATE}
const args = process.argv.slice(2);
appendFileSync(home + "/gh.log", args.join(" ").slice(0, 200) + "\\n");
const done = (value = "") => { console.log(typeof value === "string" ? value : JSON.stringify(value)); process.exit(0); };
const flags = (name) => args.flatMap((arg, index) => (arg === name ? [args[index + 1]] : []));
const command = args.slice(0, 2).join(" ");
const id = args[2]?.split("/").at(-1);
if (command === "pr list") done(Object.values(read("prs.json")).filter((pr) => ["all", pr.state.toLowerCase()].includes(flags("--state")[0]) && (!flags("--head").length || flags("--head")[0] === pr.headRefName)));
if (command === "pr view") done(read("prs.json")[id]);
if (command === "pr checks") done([]);
if (command === "label create" || command === "pr edit") done();
const issues = read("issues.json");
if (command === "issue list") done(Object.values(issues).filter((issue) => issue.state === "OPEN" && flags("--label").every((label) => issue.labels.some(({ name }) => name === label))));
if (command === "issue view") done(issues[id]);
if (command === "issue close") issues[id].state = "CLOSED";
if (command === "issue edit") issues[id].labels = [...issues[id].labels.filter(({ name }) => !flags("--remove-label").includes(name)), ...flags("--add-label").map((name) => ({ name }))];
if (command === "api graphql") {
  const issue = issues[flags("-F").find((flag) => flag.startsWith("number=")).slice(7)];
  done({ data: { repository: { issue: { lastEditedAt: issue.editedAt ?? null, timelineItems: { nodes: [{ __typename: "LabeledEvent", createdAt: "2026-01-02T00:00:00Z", label: { name: "pstack:ready" } }] } } } } });
}
write("issues.json", issues);
done();
`;

type Tracked = { key: string; title: string; body: string; priority: string; status: string; labels: string[]; createdAt: string; history: { at: string; what: string }[]; comments: string[]; links?: string[] };
const DAY = (day: number) => `2026-01-0${day}T00:00:00.000Z`;
const tracked = (key: string, title: string, values: Partial<Tracked> & { project?: string } = {}) => ({ key, title, body: "Please.\n\n- keep: it small\n\"quoted\"", priority: "Medium", status: "Todo", labels: ["mine", "pstack:ready"], createdAt: DAY(1), history: [{ at: DAY(1), what: "title" }, { at: DAY(2), what: "+pstack:ready" }], comments: [], ...values });

async function open({ todos, issues = {}, github = false, settings = {}, trackers = {} }: { todos?: string; issues?: object; github?: boolean; settings?: object; /** The issues of each fake MCP server, by its name. */ trackers?: Record<string, object[]> }) {
  const mock = startMock(out);
  const models = Object.fromEntries(["noodle", "caller"].map((id) => [id, { limit: { context: 200_000, output: 4_000 } }]));
  const roles = Object.fromEntries(["feature, refactoring", "judgment and prose"].map((role) => [role, "alpha/noodle"]));
  const trackerFile = (name: string) => join(out, `${mock.url.split(":").at(-1)}-${name}.json`);
  for (const [name, list] of Object.entries(trackers)) writeFileSync(trackerFile(name), JSON.stringify(list));
  const servers = Object.fromEntries(Object.keys(trackers).map((name) => [name, { type: "local", command: ["bun", join(import.meta.dir, "tracker-mcp.ts")], environment: { TRACKER: name.includes("linear") ? "linear" : "jira", TRACKER_FILE: trackerFile(name) } }]));
  const home = createHome(
    {
      mcp: { servers },
      model: "alpha/caller",
      plugins: [PACKAGE],
      providers: { alpha: { env: ["MOCK_KEY"], package: "@opencode/ai/providers/openai-compatible", settings: { baseURL: `${mock.url}/alpha/v1` }, models } },
      permissions: [{ action: "*", resource: "*", effect: "allow" }],
    },
    {
      "bin/gh": GH,
      "bin/fake-work": WORK,
      "work.log": "",
      "gh.log": "",
      "prs.json": "{}",
      "issues.json": JSON.stringify(issues),
      "config/opencode/opencode2-pstack.jsonc": JSON.stringify({ preset: "p", presets: { p: roles }, noodle: settings }),
    },
  );
  for (const name of ["gh", "fake-work"]) chmodSync(join(home.home, "bin", name), 0o755);
  home.env.PATH = `${join(home.home, "bin")}:${process.env.PATH}`;
  await git(home.project, "init", "-q", "-b", "main");
  writeFileSync(join(home.project, "app.txt"), "one\n");
  if (todos) writeFileSync(join(home.project, "todos.md"), todos);
  await git(home.project, "add", ".");
  await git(home.project, "commit", "-qm", "first");
  if (github) {
    const remote = join(home.home, "github.com/o/r.git");
    mkdirSync(remote, { recursive: true });
    await git(remote, "init", "-q", "--bare", "-b", "main");
    await git(home.project, "remote", "add", "origin", remote);
    await git(home.project, "push", "-q", "-u", "origin", "main");
  }

  let server = await startOpenCode({ ...home, remove: () => {} });
  const api: typeof server.api = (...args) => server.api(...args);
  const file = (name: string) => readFileSync(join(home.home, name), "utf8");
  const told = async (id: string): Promise<string[]> => {
    const read = async () => ((await api("GET", `/api/session/${id}/inbox`)) as any[]).map((item) => item.payload.text as string);
    const inbox = await read();
    const messages = ((await api("GET", `/api/session/${id}/message?limit=200`)) as any[]).flatMap((message) => (message.type === "synthetic" ? [message.text as string] : []));
    // A text that moved from one to the other in between would count twice, or not at all.
    return (await read()).length === inbox.length ? [...messages.reverse(), ...inbox] : told(id);
  };
  const command = async (id: string, text = "", name = "noodle-mode") => {
    // The end of a worker can move older texts, so the new ones are told apart by their number.
    const count = (texts: string[]) => texts.reduce((counts, item) => counts.set(item, (counts.get(item) ?? 0) + 1), new Map<string, number>());
    const before = count(await told(id));
    await api("POST", `/api/session/${id}/command`, { name: `pstack:${name}`, text });
    return until(`an answer to ${name} ${text}`, async () => [...count(await told(id))].filter(([item, times]) => times > (before.get(item) ?? 0) && !/^(<background|"|Noodle mode (took|is blocked))/.test(item)).map(([item]) => item).join("\n") || undefined);
  };
  return {
    ...home,
    calls: mock.calls,
    tracked: (name: string) => JSON.parse(readFileSync(trackerFile(name), "utf8")) as Tracked[],
    asked: (name: string) => readFileSync(`${trackerFile(name)}.log`, "utf8").trim().split("\n"),
    connected: () => until("the MCP servers", async () => (((await server.here("/api/mcp")) as any[]).filter(({ status }) => status.status === "connected").length === Object.keys(trackers).length ? true : undefined)),
    api,
    file,
    told,
    command,
    session: async () => (await api("POST", "/api/session", { title: "noodle", location: { directory: home.project } })).id as string,
    agentOf: async (id: string) => (await api("GET", `/api/session/${id}`)).agent as string | undefined,
    children: (id: string) => api("GET", `/api/session?parentID=${id}`) as Promise<{ id: string; agent: string; title: string }[]>,
    status: (id: string, text: string) => until(text, async () => {
      await Bun.sleep(500);
      const status = await command(id, "status");
      return status.includes(text) ? status : undefined;
    }),
    async shell(id: string, line: string) {
      await api("POST", `/api/session/${id}/prompt`, { text: `CALL ${btoa(JSON.stringify({ name: "shell", args: { command: line, description: "test" } }))} END` });
      await api("POST", `/api/experimental/session/${id}/wait`);
      const part = ((await api("GET", `/api/session/${id}/message`)) as any[]).flatMap((message) => (Array.isArray(message.content) ? message.content : [])).find(({ type }) => type === "tool");
      return `${part.state.status} ${JSON.stringify(part.state.error ?? part.state)}`;
    },
    mostAtOnce: () => file("work.log").split("\n").reduce(({ now, most }, line) => { const next = now + (line === "+" ? 1 : line === "-" ? -1 : 0); return { now: next, most: Math.max(most, next) }; }, { now: 0, most: 0 }).most,
    async restart() {
      await server.stop();
      server = await startOpenCode({ ...home, remove: () => {} });
    },
    async stop() {
      await server.stop();
      mock.stop();
      home.remove();
    },
  };
}

test.concurrent("todos.md without GitHub: each task gets a verified branch, two at a time, and only the user merges", async () => {
  const todos = "## Ideas\n- [ ] Not ready\n\n## Ready\n- [ ] Task one\n- [ ] Task two\n- [ ] IMPOSSIBLE task\n- [ ] BROKEN task\n- [ ] Task three\n";
  const oc = await open({ todos });
  const id = await oc.session();
  const before = await oc.agentOf(id);
  expect(await oc.command(id, "status")).toBe("Noodle mode is off.");
  const started = await oc.command(id, "keep it small");
  expect(started).toContain("`## Ready` in `todos.md`");
  expect(await oc.agentOf(id)).toBe("pstack:coordinator");
  const status = await oc.status(id, "waiting for you to merge: 3");
  for (const text of ["IMPOSSIBLE task: there is no such API", "In work: none", "Blocked: 2", "BROKEN task: it failed twice"]) expect(await oc.status(id, "Blocked: 2")).toContain(text);
  expect(status).not.toContain("Not ready");
  expect(oc.mostAtOnce()).toBe(2);
  const briefs = oc.calls.filter((call) => call.messages.includes("Goal: do this one task"));
  expect(oc.calls.find((call) => call.messages.includes("<background-result kind="))!.messages).toContain("That part of your job is taken");
  expect(briefs[0].messages).toContain("The user also says: keep it small");
  expect(briefs.some((call) => call.tools.includes("pstack_verdict"))).toBe(false);
  // One worker for each task, also for the one that came back.
  expect((await oc.children(id)).filter(({ agent }) => agent === "pstack:poteto-agent")).toHaveLength(5);

  // Nothing is ready now, so no model runs.
  const calls = oc.calls.length;
  await Bun.sleep(7_000);
  expect(oc.calls.length).toBe(calls);

  // Another session sees the same run, and no agent merges or edits the list, also without pstack.
  const other = await oc.session();
  expect(await oc.command(other, "--github")).toContain("already runs in this project");
  const branch = status.match(/Task one: branch `(.+?)`/)![1];
  expect(await oc.shell(other, `git merge ${branch}`)).toContain("only the user merges");
  expect(readFileSync(join(oc.project, "todos.md"), "utf8")).toBe(todos);

  await git(oc.project, "merge", "-q", "--no-edit", branch);
  await oc.command(id, "resume");
  await oc.status(id, "Done: 1");
  expect(readFileSync(join(oc.project, "todos.md"), "utf8")).toBe(todos.replace("[ ] Task one", "[x] Task one"));

  expect(await oc.command(id, "stop")).toContain("takes no new tasks");
  await until("the end", async () => ((await oc.told(id)).some((text) => text.startsWith("Noodle mode stopped.\nIn work: none")) ? true : undefined));
  await until("the old agent", async () => ((await oc.agentOf(id)) === (before ?? "build") ? true : undefined));
  expect(await oc.command(id, "status")).toStartWith("Noodle mode is off.");
  expect(await oc.shell(other, `git merge ${branch}`)).toStartWith("completed");
  await oc.stop();
}, 180_000);

test.concurrent("it starts only on the user's command, and says why it cannot start", async () => {
  const oc = await open({});
  const id = await oc.session();
  await oc.api("POST", `/api/session/${id}/command`, { name: "pstack:poteto-mode", text: "use the noodle bar" });
  await oc.api("POST", `/api/experimental/session/${id}/wait`);
  expect(await oc.command(id, "--noodle fix it", "how")).toContain("works only with");
  expect(await oc.command(id, "status")).toBe("Noodle mode is off.");
  expect(await oc.command(id, "--noodle", "poteto-mode")).toContain("## Ready");
  expect(existsSync(join(oc.project, "todos.md"))).toBe(false);
  expect(await oc.command(id, "--github")).toContain("no GitHub remote");
  expect(await oc.command(id, "--todo --auto")).toContain("more than one source");
  expect(await oc.command(id, "--auto")).toContain("found no issue tracker that it can use");
  mkdirSync(join(oc.project, ".opencode"), { recursive: true });
  writeFileSync(join(oc.project, ".opencode/opencode2-pstack.jsonc"), '{ "noodle": { "maxParallel": 0 } }');
  expect(await oc.command(id)).toContain("noodle.maxParallel");
  expect(await oc.command(id, "status")).toBe("Noodle mode is off.");
  expect(await oc.agentOf(id)).not.toBe("pstack:coordinator");
  await oc.stop();
}, 60_000);

test.concurrent("after a restart it goes on, without a second pull request, and stop --now keeps the work", async () => {
  const oc = await open({ todos: "## Ready\n- [ ] Task one\n- [ ] Task two\n- [ ] Task three\n", github: true, settings: { maxAwaitingApproval: 2 } });
  const id = await oc.session();
  expect(await oc.command(id, "--noodle", "poteto-mode")).toContain("Noodle mode runs");
  await until("the first work", async () => (oc.file("work.log").includes("+") ? true : undefined));
  await oc.restart();
  await oc.status(id, "waiting for you to merge: 2");
  // Two wait for the user, so the third one stays where it is.
  await oc.command(id, "resume");
  await Bun.sleep(3_000);
  const prs = JSON.parse(oc.file("prs.json"));
  expect(Object.values(prs).map((pr: any) => pr.headRefName.replace(/^.*?-/, "")).toSorted()).toEqual(["task-one", "task-two"]);
  expect(await oc.shell(id, "gh pr merge 100 --squash")).toStartWith("error");

  // The user merges one, so there is room for the third.
  prs[100].state = "MERGED";
  writeFileSync(join(oc.home, "prs.json"), JSON.stringify(prs));
  await oc.command(id, "resume");
  await oc.status(id, "In work: 1");
  await oc.command(id, "stop --now");
  await until("the end", async () => ((await oc.told(id)).some((text) => text.includes("Task three: you stopped it")) ? true : undefined));
  expect((await git(oc.project, "worktree", "list")).includes("task-three")).toBe(true);
  expect(readFileSync(join(oc.project, "todos.md"), "utf8")).toContain("- [ ] Task three");

  // A new start tries it again, on the same branch.
  await oc.command(id);
  await oc.status(id, "waiting for you to merge: 2");
  expect(Object.keys(JSON.parse(oc.file("prs.json")))).toHaveLength(3);
  await oc.stop();
}, 180_000);

test.concurrent("GitHub issues: labels follow the work, and an issue that was edited later waits", async () => {
  const issue = (number: number, title: string, values: object = {}) => ({ [number]: { number, title, body: "Please.", url: `https://github.com/o/r/issues/${number}`, state: "OPEN", labels: [{ name: "pstack:ready" }], ...values } });
  const issues = { ...issue(1, "First"), ...issue(2, "Edited", { editedAt: "2026-01-03T00:00:00Z" }), ...issue(3, "Not ready", { labels: [] }), ...issue(4, "IMPOSSIBLE", { labels: [{ name: "pstack:ready" }, { name: "P0" }] }) };
  const oc = await open({ github: true, issues });
  const id = await oc.session();
  expect(await oc.command(id, "--auto")).toContain("It found GitHub Issues");
  await oc.status(id, "waiting for you to merge: 1");
  await oc.status(id, "Blocked: 1");
  const labels = () => Object.values(JSON.parse(oc.file("issues.json"))).map((item: any) => item.labels.map((label: any) => label.name).join());
  expect(labels()).toEqual(["pstack:awaiting-approval", "pstack:ready", "", "P0,pstack:blocked"]);
  expect((await oc.told(id)).join("\n")).toContain('leaves "Edited" alone');
  // The most urgent one came first.
  expect((await oc.children(id)).filter(({ agent }) => agent === "pstack:poteto-agent").map(({ title }) => title).toSorted()).toEqual(["First", "IMPOSSIBLE"]);

  const prs = JSON.parse(oc.file("prs.json"));
  prs[100].state = "MERGED";
  writeFileSync(join(oc.home, "prs.json"), JSON.stringify(prs));
  await oc.command(id, "resume");
  await oc.status(id, "Done: 1");
  expect(JSON.parse(oc.file("issues.json"))[1].state).toBe("CLOSED");
  await until("no label", async () => (labels()[0] === "" ? true : undefined));
  await oc.stop();
}, 120_000);

test.concurrent("Linear: labels and states follow the work, through the user's MCP server and without a model call", async () => {
  const issues = [
    tracked("ENG-1", "First", { project: "Shop" }),
    tracked("ENG-2", "Edited", { project: "Shop", history: [{ at: DAY(2), what: "+pstack:ready" }, { at: DAY(3), what: "description" }] }),
    tracked("ENG-3", "Not ready", { project: "Shop", labels: [] }),
    tracked("ENG-4", "IMPOSSIBLE", { project: "Shop", priority: "Urgent" }),
    tracked("ENG-5", "Another project"),
  ];
  const oc = await open({ github: true, trackers: { "my-linear": issues }, settings: { source: "linear", linear: { team: "eng", project: "shop" } } });
  await oc.connected();
  const id = await oc.session();
  expect(await oc.command(id)).toContain("the issues of the Linear team `eng` in the project `shop` with the label `pstack:ready`");
  await oc.status(id, "waiting for you to merge: 1");
  await oc.status(id, "Blocked: 1");
  await until("both labels", async () => (JSON.stringify(oc.tracked("my-linear")).match(/pstack:(awaiting-approval|blocked)/g)?.length === 2 ? true : undefined));
  const now = oc.tracked("my-linear");
  expect(now.map(({ labels }) => labels.join())).toEqual(["mine,pstack:awaiting-approval", "mine,pstack:ready", "", "mine,pstack:blocked", "mine,pstack:ready"]);
  expect(now.map(({ status }) => status)).toEqual(["In Progress", "Todo", "Todo", "In Progress", "Todo"]);
  expect(now[0].links).toEqual(["https://github.com/o/r/pull/100"]);
  expect(now[3].comments[0]).toContain("there is no such API");
  expect((await oc.told(id)).join("\n")).toContain('leaves "Edited" alone, because it was edited after');
  const brief = oc.calls.find((call) => call.messages.includes("Goal: do this one task"))!.messages;
  for (const text of ["from Linear", "- keep: it small", "in its text"]) expect(oc.calls.some((call) => call.messages.includes(text))).toBe(true);
  expect(brief).toContain("Write `ENG-");

  // A look for new tasks costs no model call, and leaves no automation behind.
  const calls = oc.calls.length;
  const asked = oc.asked("my-linear").length;
  await oc.command(id, "resume");
  await until("another look", async () => (oc.asked("my-linear").length > asked ? true : undefined));
  await Bun.sleep(3_000);
  expect(oc.calls.length).toBe(calls);
  expect(await oc.api("GET", `/api/experimental/automation?location[directory]=${encodeURIComponent(oc.project)}`)).toEqual([]);

  const prs = JSON.parse(oc.file("prs.json"));
  prs[100].state = "MERGED";
  writeFileSync(join(oc.home, "prs.json"), JSON.stringify(prs));
  await oc.command(id, "resume");
  await oc.status(id, "Done: 1");
  await until("the end in Linear", async () => (oc.tracked("my-linear")[0].status === "Done" && oc.tracked("my-linear")[0].labels.join() === "mine" ? true : undefined));
  await oc.stop();
}, 120_000);

test.concurrent("Jira: it goes on after a restart, and reads past the five results that a search gives", async () => {
  const held = [1, 2, 3, 4, 5, 6].map((number) => tracked(`SHOP-${number}`, `Held ${number}`, { history: [{ at: DAY(2), what: "+pstack:ready" }, { at: DAY(3), what: "title" }] }));
  const oc = await open({ github: true, trackers: { atlassian: [...held, tracked("SHOP-7", "Seventh"), tracked("OTHER-1", "Another project")] }, settings: { jira: { project: "SHOP" } } });
  await oc.connected();
  const id = await oc.session();
  expect(await oc.command(id, "--jira")).toContain("the issues of the Jira project `SHOP`");
  await until("the first work", async () => (oc.file("work.log").includes("+") ? true : undefined));
  await oc.restart();
  await oc.status(id, "waiting for you to merge: 1");
  await until("the comment", async () => (oc.tracked("atlassian")[6].comments[0]?.includes("https://github.com/o/r/pull/100") ? true : undefined));
  const [seventh, other] = oc.tracked("atlassian").slice(6);
  expect([seventh.labels.join(), seventh.status]).toEqual(["mine,pstack:awaiting-approval", "In Progress"]);
  expect(other.labels).toContain("pstack:ready");

  const prs = JSON.parse(oc.file("prs.json"));
  prs[100].state = "MERGED";
  writeFileSync(join(oc.home, "prs.json"), JSON.stringify(prs));
  await oc.command(id, "resume");
  await oc.status(id, "Done: 1");
  await until("the end in Jira", async () => (oc.tracked("atlassian")[6].status === "Done" && oc.tracked("atlassian")[6].labels.join() === "mine" ? true : undefined));
  await oc.stop();
}, 120_000);

test.concurrent("a tracker without its settings does not start, and --auto counts only what it can use", async () => {
  const oc = await open({ trackers: { linear: [], jira: [] }, settings: { jira: { project: "SHOP" } } });
  await oc.connected();
  const id = await oc.session();
  expect(await oc.command(id, "--linear")).toContain("`noodle.linear.team` is missing");
  const settings = (value: object) => {
    mkdirSync(join(oc.project, ".opencode"), { recursive: true });
    writeFileSync(join(oc.project, ".opencode/opencode2-pstack.jsonc"), JSON.stringify({ noodle: value }));
  };
  settings({ linear: { team: "OPS" } });
  expect(await oc.command(id, "--linear")).toContain("no Linear team with the key `OPS`");
  settings({ linear: { team: "ENG", server: "gone" } });
  expect(await oc.command(id, "--linear")).toContain("no MCP server with the name `gone`");
  settings({ jira: { site: "y.atlassian.net" } });
  expect(await oc.command(id, "--jira")).toContain("It reaches: `x.atlassian.net`");
  settings({});
  const started = await oc.command(id, "--auto");
  expect(started).toContain("It found Jira. Linear is connected, but the setting `noodle.linear.team` is missing");
  await oc.stop();
}, 60_000);
