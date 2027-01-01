import { expect, test } from "bun:test";
import { actionsIn, type Merge, withFlag } from "../../src/shell.ts";

const kinds = (line: string) => actionsIn(line, "/repo").map((action) => action.kind);
const merge = (line: string) => actionsIn(line, "/repo").find((action) => action.kind === "merge") as Merge;

test.each([
  "gh pr merge 12 --squash",
  "gh -R o/r pr merge 12",
  "/usr/bin/gh pr merge",
  "cd /x && GH_TOKEN=y gh pr merge 12",
  "sudo -u me gh pr merge 12",
  "timeout 60 gh pr merge 12",
  "echo 12 | xargs -n1 gh pr merge",
  "for n in 1 2; do gh pr merge $n; done",
  "if true; then gh pr merge 1; fi",
  "(gh pr merge 1)",
  "gh pr checks 1 2>&1 >/dev/null; gh pr merge 1",
  "gh pr \\\n  merge 1",
  "gh 'pr' \"merge\" 1",
  "bash -lc 'gh pr merge 1'",
  'bash -c "cd /x; gh pr merge 1"',
  "eval gh pr merge 1",
  "bash <<'EOF'\ngh pr merge 1\nEOF",
  "echo $(gh pr merge 1)",
  'echo "done: $(gh pr merge 1)"',
  "echo `gh pr merge 1`",
])("finds the merge in %p", (line) => {
  expect(kinds(line)).toEqual(["merge"]);
});

test.each([
  "gh pr view 12",
  "gh pr merge --help",
  "gh pr merge 12 --disable-auto",
  'grep -rn "gh pr merge" docs',
  "echo 'gh pr merge 12'",
  "# gh pr merge 12",
  'git log --grep "git push origin main"',
  "cat > notes.md <<EOF\nRun gh pr merge 12.\ngh pr merge 12\nEOF\ncat notes.md",
  "gh api repos/o/r/pulls/12/merge",
  "gh api repos/o/r/pulls/12",
  "git push --dry-run origin main",
  "git push --tags",
  "git status > file",
])("finds nothing to stop in %p", (line) => {
  expect(kinds(line)).toEqual([]);
});

test("reads the pull request, the repository, and the flags", () => {
  expect(merge("gh pr merge -sd 12 -R o/r -t 'a title' --auto")).toMatchObject({ selector: "12", repo: "o/r", flags: ["-s", "-d", "-R", "-t", "--auto"], dynamic: false });
  expect(merge("gh pr merge --subject 'x' my-branch --match-head-commit=abc")).toMatchObject({ selector: "my-branch", sha: "abc" });
  expect(merge('gh pr merge "$PR"').dynamic).toBe(true);
  expect(merge("gh pr merge --squash").selector).toBeUndefined();
});

test("puts a flag into the right command", () => {
  const line = "cd /x && gh pr merge 12 --squash && echo merged";
  expect(withFlag(line, merge(line).at!, "--match-head-commit abc")).toBe("cd /x && gh pr merge --match-head-commit abc 12 --squash && echo merged");
  expect(merge("bash -c 'gh pr merge 1'").at).toBeUndefined();
});

test("finds merges that go around gh pr merge", () => {
  for (const line of [
    "gh api -X PUT repos/o/r/pulls/12/merge",
    "gh api --method=PUT /repos/o/r/pulls/12/merge -f merge_method=squash",
    "gh api repos/o/r/merges -f base=main -f head=x",
    "gh api graphql -f query='mutation { mergePullRequest(input: {}) { clientMutationId } }'",
    "origin pr merge 12",
  ])
    expect(kinds(line)).toEqual(["unchecked"]);
});

test("reads where a push goes", () => {
  const push = (line: string) => actionsIn(line, "/repo")[0];
  expect(push("git push")).toEqual({ kind: "push", dir: "/repo", remote: undefined, targets: [], all: false });
  expect(push("git push -u origin HEAD:main")).toMatchObject({ remote: "origin", targets: ["main"] });
  expect(push("git push origin +refs/heads/x:refs/heads/main")).toMatchObject({ targets: ["main"] });
  expect(push("git push origin :main")).toMatchObject({ targets: ["main"] });
  expect(push("git push origin feature")).toMatchObject({ targets: ["feature"] });
  expect(push("git push --mirror")).toMatchObject({ all: true });
  expect(push("cd sub && git push")).toMatchObject({ dir: "/repo/sub" });
  expect(push("git -C /other -c a=b push origin main")).toMatchObject({ dir: "/other", targets: ["main"] });
  expect(kinds("git commit -m 'x' && git push origin main")).toEqual(["commit", "push"]);
});
