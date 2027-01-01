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
const pr = JSON.parse(readFileSync(process.env.HOME + "/prs.json", "utf8"))[args[2].split("/").at(-1)];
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
async function publish(number: number, tree: string, statusCheckRollup: object[] = []) {
  await git(tree, "push", "-qf", "origin", `HEAD:refs/pull/${number}/head`);
  const pr = { number, url: `https://github.com/o/r/pull/${number}`, title: "A change", state: "OPEN", headRefOid: await git(tree, "rev-parse", "HEAD"), baseRefName: "main", statusCheckRollup };
  writeFileSync(prs, JSON.stringify({ ...JSON.parse(readFileSync(prs, "utf8")), [number]: pr }));
  return pr.headRefOid;
}

/** A pull request that adds one file, in a worktree of its own. */
async function openPullRequest(files: Record<string, string> = {}) {
  const number = ++next;
  const tree = join(opencode.home, `tree-${number}`);
  await git(opencode.project, "worktree", "add", "-q", "-b", `pr-${number}`, tree, "main");
  for (const [name, text] of Object.entries({ [`new-${number}.txt`]: "new\n", ...files })) {
    mkdirSync(join(tree, name, ".."), { recursive: true });
    writeFileSync(join(tree, name), text);
  }
  await git(tree, "add", ".");
  await git(tree, "commit", "-qm", "change");
  return { number, tree, head: await publish(number, tree) };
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
