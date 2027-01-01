// Checks which merges and pushes the plugin lets through. A fake `gh` reads its pull requests from a file.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { $ } from "bun";
import { startMock } from "./mock.ts";
import { createHome, PACKAGE, startOpenCode, until } from "./opencode.ts";

const out = mkdtempSync(join(tmpdir(), "opencode2-pstack-gate-"));
const mock = startMock(out);
let opencode: Awaited<ReturnType<typeof startOpenCode>>;
let prs: string;
let merges: string;
let next = 0;

const git = (cwd: string, ...args: string[]) => $`git -c user.name=t -c user.email=t@t ${args}`.cwd(cwd).quiet().text().then((text) => text.trim());

const GH = `#!/usr/bin/env bun
import { appendFileSync, readFileSync } from "node:fs";
const args = process.argv.slice(2);
if (args[1] === "merge") { appendFileSync(process.env.HOME + "/merges", args.join(" ") + "\\n"); process.exit(0); }
const prs = JSON.parse(readFileSync(process.env.HOME + "/prs.json", "utf8"));
const done = (value) => { console.log(typeof value === "string" ? value : JSON.stringify(value)); process.exit(0); };
const command = args.slice(0, 2).join(" ");
const flag = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
if (command === "pr list") done(Object.values(prs).filter((pr) => ["all", pr.state.toLowerCase()].includes(flag("--state")) && (!flag("--head") || flag("--head") === pr.headRefName)));
if (command === "pr create") done("created");
if (command === "pr checks") done(prs[args[2].split("/").at(-1)].required ?? []);
if (command === "repo view") done("o/r");
if (command === "run view") done({ attempt: Number(args[2]) });
if (command === "run rerun") done("rerun started");
const pr = prs[args[2].split("/").at(-1)];
if (!pr) { console.error("no pull requests found"); process.exit(1); }
console.log(JSON.stringify(pr));
`;

beforeAll(async () => {
  const models = { caller: { limit: { context: 200_000, output: 4_000 } } };
  const home = createHome(
    {
      model: "alpha/caller",
      plugins: [PACKAGE],
      providers: { alpha: { env: ["MOCK_KEY"], package: "@opencode/ai/providers/openai-compatible", settings: { baseURL: `${mock.url}/alpha/v1` }, models } },
      permissions: [{ action: "*", resource: "*", effect: "allow" }],
    },
    { "bin/gh": GH, "prs.json": "{}", merges: "" },
  );
  chmodSync(join(home.home, "bin/gh"), 0o755);
  home.env.PATH = `${join(home.home, "bin")}:${process.env.PATH}`;
  [prs, merges] = [join(home.home, "prs.json"), join(home.home, "merges")];
  const remote = join(home.home, "github.com/o/r.git");
  mkdirSync(remote, { recursive: true });
  await git(remote, "init", "-q", "--bare", "-b", "main");
  await git(home.project, "init", "-q", "-b", "main");
  await git(home.project, "remote", "add", "origin", remote);
  writeFileSync(join(home.project, "app.txt"), "one\ntwo\nthree\n");
  await git(home.project, "add", ".");
  await git(home.project, "commit", "-qm", "first");
  await git(home.project, "push", "-q", "-u", "origin", "main");
  opencode = await startOpenCode(home);
}, 60_000);

afterAll(async () => {
  await opencode?.stop();
  mock.stop();
  rmSync(out, { recursive: true, force: true });
});

/** Publishes the branch's head as the pull request's head, as GitHub would. */
async function publish(number: number, tree: string, statusCheckRollup: object[] = [], values: object = {}) {
  await git(tree, "push", "-qf", "origin", `HEAD:refs/pull/${number}/head`, "HEAD");
  const pr = { number, url: `https://github.com/o/r/pull/${number}`, title: "A change", state: "OPEN", headRefOid: await git(tree, "rev-parse", "HEAD"), headRefName: await git(tree, "branch", "--show-current"), isCrossRepository: false, baseRefName: "main", body: "", statusCheckRollup, ...values };
  writeFileSync(prs, JSON.stringify({ ...JSON.parse(readFileSync(prs, "utf8")), [number]: pr }));
  return pr.headRefOid;
}

/** A pull request that adds one file, in a worktree of its own. */
async function openPullRequest(files: Record<string, string> = {}, values: object = {}) {
  const number = ++next;
  const tree = join(opencode.home, `tree-${number}`);
  await git(opencode.project, "worktree", "add", "-q", "-b", `pr-${number}`, tree, "main");
  for (const [name, text] of Object.entries({ [`new-${number}.txt`]: "new\n", ...files })) {
    mkdirSync(join(tree, name, ".."), { recursive: true });
    writeFileSync(join(tree, name), text);
  }
  await git(tree, "add", ".");
  await git(tree, "commit", "-qm", "change");
  return { number, tree, head: await publish(number, tree, [], values) };
}

const open = async (directory = opencode.project, agent?: string) => (await opencode.api("POST", "/api/session", { title: "gate", location: { directory }, ...(agent ? { agent } : {}) })).id as string;
const wait = (id: string) => opencode.api("POST", `/api/experimental/session/${id}/wait`);
const command = (id: string, name: string, text = "") => opencode.api("POST", `/api/session/${id}/command`, { name: `pstack:${name}`, text });
const inbox = async (id: string) => ((await opencode.api("GET", `/api/session/${id}/inbox`)) as any[]).map((item) => item.payload.text as string);

/** A session that uses pstack. */
async function openPstack() {
  const id = await open();
  await command(id, "unslop", "hello");
  await wait(id);
  return id;
}

/** Has the session's model make one tool call, and gives its result as text. */
async function call(id: string, name: string, args: object) {
  await opencode.api("POST", `/api/session/${id}/prompt`, { text: `CALL ${btoa(JSON.stringify({ name, args }))} END` });
  await wait(id);
  const messages: any[] = await opencode.api("GET", `/api/session/${id}/message`); // Newest first.
  const last = messages.flatMap((message) => (Array.isArray(message.content) ? message.content : [])).find((part) => part.type === "tool");
  return `${last.state.status} ${JSON.stringify(last.state.error ?? last.state)}`;
}
const shell = (id: string, line: string) => call(id, "shell", { command: line, description: "test" });
const merged = () => readFileSync(merges, "utf8").trim().split("\n").filter(Boolean);

async function submit(tree: string, pr: number, values: object = {}) {
  const id = await open(tree, "pstack:verifier");
  const evidence = join(opencode.home, `evidence-${crypto.randomUUID()}.txt`);
  writeFileSync(evidence, "12 pass\n");
  const result = await call(id, "pstack_verdict", { pr: String(pr), result: "PASS", surface: "other", report: "Ran it.", evidence: [{ type: "test-output", path: evidence }], ...values });
  return { id, result };
}

test("a merge waits for a verdict, and then lands the verified commit", async () => {
  const { number, tree, head } = await openPullRequest();
  const id = await openPstack();
  const stopped = await shell(id, `gh pr merge ${number} --squash`);
  expect(stopped).toStartWith("error");
  expect(stopped).toContain("no verifier has checked it");
  expect(stopped).toContain("pstack:verifier");
  expect(merged()).toEqual([]);

  expect((await submit(tree, number)).result).toStartWith("completed");
  expect(await shell(id, `cd ${opencode.project} && gh pr merge ${number} --squash && echo landed`)).toStartWith("completed");
  expect(merged()).toEqual([`pr merge --match-head-commit ${head} ${number} --squash`]);
}, 60_000);

test("Code Mode does not go around the gate", async () => {
  const { number } = await openPullRequest();
  const before = merged();
  const result = await call(await openPstack(), "execute", { code: `return await tools.shell({ command: "gh pr merge ${number}" })` });
  expect(result).toContain("no verifier has checked it");
  expect(merged()).toEqual(before);
}, 60_000);

test("only the verifier has the verdict tool, and it cannot commit, push, or merge", async () => {
  const { number, tree } = await openPullRequest();
  const id = await openPstack();
  expect(mock.calls.at(-1)!.tools).not.toContain("pstack_verdict");
  expect(await call(id, "pstack_verdict", { pr: String(number), result: "PASS", surface: "other", report: "x", evidence: [] })).toStartWith("error");
  const verifier = await open(tree, "pstack:verifier");
  for (const line of ["git commit --allow-empty -m x", "git push origin HEAD", `gh pr merge ${number}`]) expect(await shell(verifier, line)).toContain("never commits, pushes, or merges");
  expect(mock.calls.at(-1)!.tools).toContain("pstack_verdict");
  expect(mock.calls.at(-1)!.tools).not.toContain("write");
  expect(await call(verifier, "write", { path: join(tree, "x.txt"), content: "x" })).toStartWith("error");
  expect(existsSync(join(tree, "x.txt"))).toBe(false);
  const scratch = join(opencode.home, "scratch");
  expect(await shell(verifier, `git init -q ${scratch} && cd ${scratch} && git -c user.name=t -c user.email=t@t commit --allow-empty -m x`)).toStartWith("completed");
}, 60_000);

test("a verdict needs real evidence, of the right type, on the commit that would land", async () => {
  const { number, tree } = await openPullRequest();
  const log = join(opencode.home, "log.txt");
  writeFileSync(log, "ok\n");
  const refused = async (values: object) => (await submit(tree, number, values)).result;
  expect(await refused({ evidence: [] })).toContain("needs evidence of the type `test-output`");
  expect(await refused({ evidence: [{ type: "test-output", path: "/missing" }] })).toContain("is not the absolute path of a file");
  expect(await refused({ surface: "ui", evidence: [{ type: "test-output", path: log }] })).toContain("`recording` or `screenshot`");
  expect(await refused({ surface: "ui", evidence: [{ type: "screenshot", path: log }] })).toContain("is not a screenshot");
  expect((await submit(opencode.project, number)).result).toContain("Check out that commit");
  writeFileSync(join(tree, `new-${number}.txt`), "edited\n");
  expect(await refused({})).toContain("tracked files differ");
}, 60_000);

test("a missing recording and a finding of Bombadil are shown, and do not stop the merge", async () => {
  const { number, tree } = await openPullRequest();
  const shot = join(opencode.home, "shot.png");
  writeFileSync(shot, "png");
  const ui = { surface: "ui", evidence: [{ type: "screenshot", path: shot }] };
  const first = await submit(tree, number, ui);
  expect(first.result).toContain("say in `noRecording` why");
  // Without a browser there is no screenshot either.
  const log = join(opencode.home, "run.log");
  writeFileSync(log, "1 pass");
  const bare = { surface: "ui", evidence: [{ type: "terminal", path: log }] };
  expect((await submit(tree, number, bare)).result).toContain("needs evidence of the type `recording` or `screenshot`");
  expect((await submit(tree, number, { ...bare, noRecording: "No browser here." })).result).toStartWith("completed");
  const instructions = async (id: string) => JSON.stringify(await opencode.api("GET", `/api/experimental/session/${id}/instructions/entries`));
  expect(await instructions(first.id)).toContain("Recordings of user interfaces are on");
  expect(await instructions(first.id)).not.toContain("Bombadil is on");

  const config = join(opencode.home, "config/opencode/opencode2-pstack.jsonc");
  writeFileSync(config, '{ "gate": { "uiRecording": false, "bombadil": true } }');
  try {
    const second = await submit(tree, number, ui);
    expect(second.result).toContain("`gate.bombadil` is on");
    expect(await instructions(second.id)).toContain("docs/bombadil.md");
    expect(await instructions(second.id)).not.toContain("Recordings of user interfaces are on");
    expect((await submit(tree, number, { ...ui, result: "PASS+NOTES", noRecording: "No browser here.", bombadil: "noUncaughtExceptions broke." })).result).toStartWith("completed");
  } finally {
    rmSync(config);
  }
  const id = await openPstack();
  expect(await instructions(id)).not.toContain("Recordings of user interfaces are on");
  for (const name of ["evidence", "review"]) {
    await command(id, name, name === "evidence" ? String(number) : "");
    const shown = (await inbox(id)).at(-1)!;
    expect(shown).toContain("No recording: No browser here.");
    expect(shown).toContain("Bombadil: noUncaughtExceptions broke.");
  }
  expect(await shell(id, `gh pr merge ${number}`)).toStartWith("completed");
}, 60_000);

test("a pass cannot call a changed page something else", async () => {
  const { number, tree } = await openPullRequest({ "index.html": "<p>Hi</p>" });
  expect((await submit(tree, number, { noRecording: "Not needed." })).result).toContain("it changes `index.html`");
  const config = join(opencode.home, "config/opencode/opencode2-pstack.jsonc");
  writeFileSync(config, '{ "gate": { "uiRecording": false } }');
  try {
    expect((await submit(tree, number)).result).toStartWith("completed");
  } finally {
    rmSync(config);
  }
}, 60_000);

test("when lint violations must not increase, more of them stop a pass, and weaker rules need the user", async () => {
  const { number, tree } = await openPullRequest();
  const config = join(opencode.home, "config/opencode/opencode2-pstack.jsonc");
  const lint = { command: "npm run lint", base: 2, head: 3, silenced: [] };
  writeFileSync(config, '{ "gate": { "noNewLintViolations": true } }');
  try {
    const more = await submit(tree, number, { lint });
    expect(more.result).toContain("from 2 to 3");
    expect(JSON.stringify(await opencode.api("GET", `/api/experimental/session/${more.id}/instructions/entries`))).toContain("docs/lint.md");
    expect((await submit(tree, number, { lint: { ...lint, head: 2, weakened: "It turns `no-eval` off." } })).result).toStartWith("completed");
  } finally {
    rmSync(config);
  }
  const id = await openPstack();
  const stopped = await shell(id, `gh pr merge ${number}`);
  expect(stopped).toContain("it weakens the lint rules: It turns `no-eval` off.");
  expect(stopped).toContain(`/pstack:approve ${number}`);
  await command(id, "evidence", String(number));
  expect((await inbox(id)).at(-1)!).toContain("Lint violations: 2 before, 2 now");
}, 60_000);

test("new code needs a new verdict, and a rebase that changes nothing does not", async () => {
  const { number, tree } = await openPullRequest();
  const id = await openPstack();
  await submit(tree, number);
  // main moves on, and the branch is rebased onto it.
  writeFileSync(join(opencode.project, "other.txt"), `${number}\n`);
  await git(opencode.project, "add", "other.txt");
  await git(opencode.project, "commit", "-qm", "other");
  await git(opencode.project, "push", "-q");
  await git(tree, "rebase", "-q", "main");
  await publish(number, tree, [{ status: "IN_PROGRESS", conclusion: "" }]);
  expect(await shell(id, `gh pr merge ${number}`)).toContain("its checks are still running");
  const rebased = await publish(number, tree, [{ status: "COMPLETED", conclusion: "SUCCESS" }]);
  expect(await shell(id, `gh pr merge ${number}`)).toStartWith("completed");
  expect(merged().at(-1)).toContain(rebased);

  writeFileSync(join(tree, `new-${number}.txt`), "\tnew\n");
  await git(tree, "commit", "-qam", "only whitespace");
  await publish(number, tree);
  expect(await shell(id, `gh pr merge ${number}`)).toContain("its code changed after the last verdict");
}, 60_000);

test("the last verdict counts, and changed evidence does not", async () => {
  const { number, tree } = await openPullRequest();
  const id = await openPstack();
  await submit(tree, number);
  await submit(tree, number, { result: "FAIL", report: "The total is wrong.", evidence: [] });
  expect(await shell(id, `gh pr merge ${number}`)).toContain("The total is wrong.");
  const { result } = await submit(tree, number, { result: "PASS+NOTES" });
  const folder = result.match(/The evidence is in ([^\s"]+)\. It/)![1];
  writeFileSync(join(folder, readdirSync(folder).find((name) => name.startsWith("1-"))!), "13 pass\n");
  expect(await shell(id, `gh pr merge ${number}`)).toContain("was changed after the verdict");
}, 60_000);

test("a merge that the plugin cannot check is stopped", async () => {
  const { number, tree } = await openPullRequest();
  const id = await openPstack();
  await submit(tree, number);
  const before = merged();
  for (const [line, why] of [
    [`gh pr merge ${number} --auto`, "nobody verified"],
    [`gh pr merge ${number} --admin`, "goes around the rules"],
    [`PR=${number}; gh pr merge $PR`, "comes from a variable"],
    [`bash -c 'gh pr merge ${number}'`, "inside another command"],
    [`gh pr merge ${number}; gh pr merge ${number}`, "more than one"],
    [`gh api -X PUT repos/o/r/pulls/${number}/merge`, "cannot check a merge through"],
    ["gh pr merge 999", "no pull requests found"],
    [`gh pr merge ${number} --match-head-commit 1234567`, "names another commit"],
  ])
    expect(await shell(id, line)).toContain(why);
  expect(merged()).toEqual(before);
}, 60_000);

test("a push to the default branch is stopped, and to another branch is not", async () => {
  const id = await openPstack();
  for (const line of ["git push", "git push origin HEAD:main", "git push --all"]) expect(await shell(id, line)).toContain("this push to `main`");
  expect(await shell(id, "git push origin HEAD:refs/heads/side")).toStartWith("completed");
  await command(id, "skip-gate", "push a hotfix");
  expect(await shell(id, "git push")).toStartWith("completed");
  expect(await shell(id, "git push")).toContain("this push to `main`");
}, 60_000);

test("the user can let one pull request through, with a reason", async () => {
  const { number, tree } = await openPullRequest();
  const id = await openPstack();
  await command(id, "skip-gate", String(number));
  const [form]: any[] = await opencode.api("GET", `/api/session/${id}/form`);
  expect(form.title).toBe(`Let PR ${number} merge without a verdict?`);
  expect(await shell(id, `gh pr merge ${number}`)).toContain("no verifier has checked it");
  await opencode.api("POST", `/api/session/${id}/form/${form.id}/reply`, { answer: { reason: "docs only" } });
  await until("the note", async () => JSON.stringify(await opencode.api("GET", `/api/session/${id}/message`)).includes("merge without a verdict") || (await inbox(id)).some((text) => text.includes("merge without a verdict")) || undefined);
  expect(await shell(id, `gh pr merge ${number}`)).toStartWith("completed");
  writeFileSync(join(tree, "more.txt"), "more\n");
  await git(tree, "add", ".");
  await git(tree, "commit", "-qm", "more");
  await publish(number, tree);
  expect(await shell(id, `gh pr merge ${number}`)).toContain("no verifier has checked it");
}, 60_000);

test("a pull request cannot turn the gate off for itself, and the target branch can", async () => {
  const off = '{ "gate": { "merge": "off" } }';
  const { number, tree } = await openPullRequest({ ".opencode/opencode2-pstack.jsonc": off });
  const id = await openPstack();
  expect(await shell(id, `gh pr merge ${number}`)).toContain("no verifier has checked it");
  await git(opencode.project, "merge", "-q", `pr-${number}`);
  await git(opencode.project, "push", "-q");
  const other = await openPullRequest();
  expect(await shell(id, `gh pr merge ${other.number}`)).toStartWith("completed");
  await git(opencode.project, "rm", "-qr", ".opencode");
  await git(opencode.project, "commit", "-qm", "on again");
  await git(opencode.project, "push", "-q");
  expect(existsSync(tree)).toBe(true);
}, 60_000);

test("a session without pstack merges as before", async () => {
  const { number } = await openPullRequest();
  const id = await open();
  expect(await shell(id, `gh pr merge ${number} --auto`)).toStartWith("completed");
  expect(merged().at(-1)).toBe(`pr merge ${number} --auto`);
  expect(mock.calls.at(-1)!.tools).not.toContain("pstack_verdict");
}, 60_000);

test("/pstack:evidence shows the state without a model call", async () => {
  const { number, tree } = await openPullRequest();
  const id = await open();
  const calls = mock.calls.length;
  const state = async () => {
    await command(id, "evidence", String(number));
    return (await inbox(id)).at(-1)!;
  };
  expect(await state()).toContain("in development");
  expect(mock.calls.length).toBe(calls);
  const verifier = await open(tree, "pstack:verifier");
  await opencode.api("POST", `/api/session/${verifier}/prompt`, { text: `Check it.\nPR: ${number}` });
  await until("the verifier", async () => (await state()).includes("being verified") || undefined);
  await submit(tree, number);
  expect(await state()).toContain("waiting for approval");
  expect(await state()).toContain("- test-output: ");
}, 60_000);

/** Answers the form that is open in this session, as the user would. */
async function answerForm(id: string, answer: object) {
  const form = await until("a form", async () => ((await opencode.api("GET", `/api/session/${id}/form`)) as any[])[0]);
  await opencode.api("POST", `/api/session/${id}/form/${form.id}/reply`, { answer });
}

test("a sensitive pull request also needs the user's approval, for the code as it is", async () => {
  const { number, tree } = await openPullRequest({ "src/auth/token.ts": "1\n" });
  const id = await openPstack();
  await submit(tree, number);
  const stopped = await shell(id, `gh pr merge ${number}`);
  expect(stopped).toStartWith("error");
  expect(stopped).toContain("src/auth/token.ts");
  expect(stopped).toContain(`/pstack:approve ${number}`);

  const calls = mock.calls.length;
  await command(id, "approve", `${number} looked at the diff`);
  await answerForm(id, { answer: "approve" });
  await until("the approval", async () => (await inbox(id)).some((text) => text.startsWith(`You approved PR ${number}`)));
  expect((await inbox(id)).join("\n")).toContain("Verdict: PASS");
  expect(mock.calls.length).toBe(calls);
  expect(await shell(id, `gh pr merge ${number}`)).toStartWith("completed");

  writeFileSync(join(tree, "src/auth/token.ts"), "2\n");
  await git(tree, "commit", "-qam", "more");
  await publish(number, tree);
  await submit(tree, number);
  expect(await shell(id, `gh pr merge ${number}`)).toContain("the user has not approved it");
}, 60_000);

test("without a yes there is no approval, and a verifier's mark counts as sensitive", async () => {
  const { number, tree } = await openPullRequest();
  const id = await openPstack();
  await submit(tree, number, { sensitive: "Guests can now open the admin page." });
  await submit(tree, number);
  expect(await shell(id, `gh pr merge ${number}`)).toContain("Guests can now open the admin page.");
  await command(id, "approve", String(number));
  await answerForm(id, { answer: "wait" });
  await Bun.sleep(500);
  expect(await shell(id, `gh pr merge ${number}`)).toContain("the user has not approved it");
  // Skipping the verdict does not approve.
  await command(id, "skip-gate", `${number} seen`);
  expect(await shell(id, `gh pr merge ${number}`)).toContain("the user has not approved it");
}, 60_000);

test("failed checks stop a merge, and run again only once", async () => {
  const { number, tree } = await openPullRequest();
  const id = await openPstack();
  await submit(tree, number);
  const checks = [{ name: "test", status: "COMPLETED", conclusion: "FAILURE" }, { name: "build", status: "COMPLETED", conclusion: "SUCCESS" }];
  await publish(number, tree, checks);
  expect(await shell(id, `gh pr merge ${number}`)).toContain("1 of its checks failed");
  // The fake `gh` reads the attempt from the run's number.
  expect(await shell(id, "gh run rerun 1 --failed")).toStartWith("completed");
  expect(await shell(id, "gh run rerun 2 --failed")).toContain("already ran again once");
  await publish(number, tree, checks, { required: [{ name: "build" }] });
  expect(await shell(id, `gh pr merge ${number}`)).toStartWith("completed");
}, 60_000);

test("a bug gets one pull request, and a feature can have more", async () => {
  const first = await openPullRequest({ "shared.txt": "1\n" }, { title: "fix: the total", body: "Fixes #77", files: [{ path: "shared.txt" }] });
  const { tree } = await openPullRequest({ "shared.txt": "2\n" });
  const id = await openPstack();
  const create = (rest: string) => shell(id, `cd ${tree} && gh pr create ${rest}`);
  const second = await create("--title 'fix(cart): the total' --body \"$(cat <<'EOF'\nCloses #77\nEOF\n)\"");
  expect(second).toStartWith("error");
  expect(second).toContain(`https://github.com/o/r/pull/${first.number}`);
  expect(await create("--title 'feat: part two' --body 'Closes #77'")).toStartWith("completed");
  expect(await create("--title 'fix: another' --body 'Closes #78'")).toStartWith("completed");
  const warned = await create("--title 'fix: no issue' --body none");
  expect(warned).toStartWith("completed");
  expect(warned).toContain("touch the same files");
}, 60_000);

test("/pstack:review lists what waits for the user, and what happened", async () => {
  const sensitive = await openPullRequest({ "billing.ts": "1\n" });
  const ready = await openPullRequest();
  const unverified = await openPullRequest();
  const id = await openPstack();
  await Promise.all([sensitive, ready].map(({ tree, number }) => submit(tree, number)));
  await shell(id, `gh pr merge ${unverified.number}`);
  const calls = mock.calls.length;
  const review = async () => {
    const before = (await inbox(id)).length;
    await command(id, "review");
    const text = await until("the review", async () => (await inbox(id)).slice(before)[0]);
    const parts = text.split(/^(?=\S.*: (?:\d+|none)$)/m);
    const part = (title: string) => parts.find((item) => item.startsWith(title))!;
    return { approval: part("Waiting"), ready: part("Verified"), stuck: part("Not ready"), events: part("Stopped") };
  };
  const first = await review();
  expect(first.approval).toContain(`PR ${sensitive.number},`);
  expect(first.approval).toContain("billing.ts");
  expect(first.ready).toContain(`PR ${ready.number},`);
  expect(first.ready).toContain("evidence: ");
  expect(first.stuck).toContain(`PR ${unverified.number},`);
  expect(first.events).toContain(`the merge of PR ${unverified.number}: no verifier has checked it`);
  expect(mock.calls.length).toBe(calls);
  const second = await review();
  expect(second.approval).toBe(first.approval);
  expect(second.events).toStartWith("Stopped");
  expect(second.events).toContain("none");
}, 60_000);

const children = async (id: string) => (await opencode.api("GET", `/api/session?parentID=${id}`)) as { id: string; agent: string; title: string; location: { directory: string } }[];
const childOf = (id: string, agent: string) => until(`a ${agent}`, async () => (await children(id)).find((child) => child.agent === agent));
const record = () => readFileSync(join(opencode.home, "data/opencode2-pstack/o/r/mistakes.tsv"), "utf8");
const report = (name: string, places: object[]) => ({ name, wrong: "a > LIMIT", right: "a >= LIMIT", places });

test("a bug fix that passes starts a search, and a repeated mistake gets one guard that only the user lands", async () => {
  const same = { "a.ts": "// a\nif (a > LIMIT) stop();\n", "b.ts": "if (b > LIMIT) stop();\n" };
  const { number, tree, head } = await openPullRequest(same, { title: "fix: the limit" });
  const { id } = await submit(tree, number);
  const scout = await childOf(id, "pstack:mistake-scout");
  // The session shows up before its first prompt, so an idle session may not have started yet.
  const search = await until("the search", async () => mock.calls.findLast((call) => call.tools.includes("pstack_mistake") && call.messages.includes("Known mistakes")));
  await wait(scout.id);
  expect(search.tools).not.toContain("write");
  expect(await shell(scout.id, "touch x")).toContain("changes nothing itself");
  expect(await call(scout.id, "pstack_mistake", report("strict-limit", [{ file: "a.ts", line: 9 }]))).toContain("has no text on line 9");
  expect(await call(scout.id, "pstack_mistake", report("strict-limit", [{ file: "a.ts", line: 2 }, { file: "b.ts", line: 1 }]))).toContain("3 times");

  const worker = await childOf(id, "pstack:poteto-agent");
  const brief = await until("the brief", async () => mock.calls.findLast((call) => call.messages.includes("make one repeated mistake impossible"))?.messages);
  await wait(worker.id);
  for (const text of ["a.ts:2", "b.ts:1", `--base pr-${number}`]) expect(brief).toContain(text);
  const { location } = await opencode.api("GET", `/api/session/${worker.id}`);
  expect(await git(location.directory, "rev-parse", "HEAD")).toBe(head);
  const branch = await git(location.directory, "branch", "--show-current");
  expect(branch).toStartWith("prevent/strict-limit-");

  // The guard's own pull request passes. It starts no search, and no agent can merge it.
  writeFileSync(join(location.directory, "guard.txt"), "x\n");
  await git(location.directory, "add", ".");
  await git(location.directory, "commit", "-qm", "guard");
  const guard = ++next;
  await publish(guard, location.directory, [], { title: "fix: guard" });
  const verified = await submit(location.directory, guard);
  await until("the note", async () => `${JSON.stringify(await opencode.api("GET", `/api/session/${verified.id}/message`))}${await inbox(verified.id)}`.includes("passed its verification and waits") || undefined);
  expect(await children(verified.id)).toEqual([]);
  expect(await shell(await openPstack(), `gh pr merge ${guard}`)).toContain("the user decides on those");

  // While it is open, another class waits. When the user closes it, that one is not proposed again, and the next one starts.
  expect(await call(scout.id, "pstack_mistake", report("other", [{ file: "a.ts", line: 1 }]))).toContain("2 times");
  await Bun.sleep(1000);
  expect((await children(id)).filter(({ agent }) => agent === "pstack:poteto-agent")).toHaveLength(1);
  await publish(guard, location.directory, [], { state: "CLOSED" });
  await command(id, "review");
  await until("the next guard", async () => (await children(id)).some(({ title }) => title === "Guard against other") || undefined);
  expect(record()).toContain("\tstrict-limit\tguard-rejected\t");
}, 60_000);

test("one mistake is only recorded, and a second session adds to it", async () => {
  const fix = async () => {
    const { number, tree } = await openPullRequest({}, { title: "fix(ui): the date" });
    const { id } = await submit(tree, number);
    await submit(tree, number);
    return { id, scout: await childOf(id, "pstack:mistake-scout") };
  };
  const [first, second] = [await fix(), await fix()];
  expect((await children(first.id)).length).toBe(1);
  expect(await call(first.scout.id, "pstack_mistake", report("local-date", []))).toContain("1 times");
  expect(await call(second.scout.id, "pstack_mistake", report("local-date", []))).toContain("2 times");
}, 60_000);

test("a correction by the user goes into the same record, and off turns all of it off", async () => {
  const id = await openPstack();
  expect(await call(id, "pstack_mistake", report("corrected", []))).toContain("1 times");
  const { number, tree } = await openPullRequest({}, { title: "feat: no bug" });
  const feature = await submit(tree, number);
  const settings = join(opencode.home, "config/opencode/opencode2-pstack.jsonc");
  writeFileSync(settings, '{ "prevention": { "afterBugFix": "off" } }');
  const quiet = await openPullRequest({}, { title: "fix: quiet" });
  const off = await submit(quiet.tree, quiet.number);
  await shell(id, "true");
  expect(mock.calls.at(-1)!.tools).not.toContain("pstack_mistake");
  rmSync(settings);
  await Bun.sleep(500);
  expect(await children(feature.id)).toEqual([]);
  expect(await children(off.id)).toEqual([]);
}, 60_000);
