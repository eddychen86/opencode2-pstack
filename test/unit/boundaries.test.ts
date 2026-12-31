import { expect, test } from "bun:test";
import { isBugFix, issuesOf, SENSITIVE, sensitiveFiles } from "../../src/boundaries.ts";
import { actionsIn } from "../../src/shell.ts";

test("finds the files that need an approval", () => {
  const sensitive = ["src/auth/token.ts", "src/OAuth.ts", "lib/authorize.rb", "app/LoginForm.tsx", "api/session.go", "src/permissions.ts", "payments/card.py", "billing.md", "Checkout.vue", ".env", "apps/web/.env.local", "k8s/secrets.yaml", ".github/workflows/ci.yml", "packages/a/.opencode/opencode.jsonc"];
  const plain = ["src/author.ts", "docs/authors.md", "src/cart.ts", "process.env.ts", ".github/CODEOWNERS", "my.opencode/x.ts"];
  expect(sensitiveFiles([...sensitive, ...plain], SENSITIVE)).toEqual(sensitive);
});

test("an entry of the user can hold stars", () => {
  const files = ["keys/a.pem", "infra/prod/main.tf", "infra/prod/net/main.tf", "a+b/x"];
  expect(sensitiveFiles(files, ["*.pem"])).toEqual(["keys/a.pem"]);
  expect(sensitiveFiles(files, ["infra/*/main.tf"])).toEqual(["infra/prod/main.tf"]);
  expect(sensitiveFiles(files, ["infra/**/main.tf"])).toEqual(["infra/prod/main.tf", "infra/prod/net/main.tf"]);
  expect(sensitiveFiles(files, ["a+b"])).toEqual(["a+b/x"]);
});

test("knows a bug fix and its issue", () => {
  for (const title of ["fix: x", "fix(cart): x", "Fix(cart)!: x"]) expect(isBugFix(title)).toBe(true);
  for (const title of ["feat: fix x", "fixture: x", "fix x"]) expect(isBugFix(title)).toBe(false);
  const issues = (title: string, text = "") => issuesOf({ title, text, repo: "O/r" });
  expect(issues("fix: x", "Fixes #12, closes: #13 and resolves o/r#12")).toEqual(["#12", "#13"]);
  expect(issues("fix: x", "Fixes https://github.com/o/r/issues/7. Fixes a/b#8")).toEqual(["#7", "a/b#8"]);
  expect(issues("fix: the total (#4)")).toEqual(["#4"]);
  expect(issues("feat: part 2 (#4)", "See #5. Prefixes #6")).toEqual([]);
});

test("reads what opens a pull request or runs checks again", () => {
  const found = (line: string) => actionsIn(line, "/w");
  expect(found("cd a && gh pr create -t 'fix: x' --body-file b.md")).toEqual([{ kind: "create", dir: "/w/a", repo: undefined, title: "fix: x", bodyFile: "b.md" }]);
  expect(found("gh pr new --fill -R o/r")).toEqual([{ kind: "create", dir: "/w", repo: "o/r", title: undefined, bodyFile: undefined }]);
  expect(found("gh pr create --help; gh pr list; gh run view 1")).toEqual([]);
  expect(found("gh run rerun 12 --failed")).toEqual([{ kind: "rerun", dir: "/w", repo: undefined, run: "12", job: undefined }]);
  expect(found("gh run rerun --job 5")).toEqual([{ kind: "rerun", dir: "/w", repo: undefined, run: undefined, job: "5" }]);
  expect(found("gh api -X POST repos/o/r/actions/runs/9/rerun-failed-jobs")).toEqual([{ kind: "rerun", dir: "/w", repo: "o/r", run: "9" }]);
  expect(found("gh api -X POST repos/{owner}/{repo}/actions/jobs/9/rerun")).toEqual([{ kind: "rerun", dir: "/w", repo: undefined, job: "9" }]);
});
