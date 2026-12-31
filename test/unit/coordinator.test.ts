import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { shellProblem } from "../../src/coordinator.ts";
import { addRow, lastRows } from "../../src/log.ts";
import { actionsIn } from "../../src/shell.ts";

test.each([
  "git status --short 2>&1 | head -5",
  "cd /w && git -C /x log --oneline -5 origin/main..HEAD > /dev/null",
  "git worktree add -b fix/a ../a origin/main && git worktree list",
  "git fetch -q origin main && git branch -a && git branch --show-current",
  "git branch --list 'fix/*'",
  "git branch -avv",
  "gh pr view 3 --json state,title --jq .state; gh pr checks 3",
  "gh issue edit 4 --add-label in-progress --remove-label ready",
  "gh issue close 4 --comment done",
  "gh api repos/o/r/pulls/3/comments --paginate",
  "gh api -X GET repos/o/r",
  "rg -n 'a > b' src | sort -u | wc -l",
  "find . -name '*.ts' -newer x",
  'echo "$(git rev-parse HEAD)"',
  "if test -f a; then cat a; fi",
])("the coordinator may run %s", (line) => expect(shellProblem(line)).toBeUndefined());

test.each([
  "git status > file",
  "git status >> file",
  "echo x >| file",
  "echo x &> file",
  "cat a 2> err.txt",
  "echo x >& file",
  "> file",
  "git commit -am x",
  "git push",
  "git branch new",
  "git branch -D old",
  "git checkout -b x",
  "git worktree remove ../a",
  "git fetch origin main:main",
  "git log --output=f",
  "git log --outp=f",
  "git grep -Ovim x",
  "git -c alias.x='!touch f' x",
  "git tag v1",
  "git config user.name x",
  "gh pr create --fill",
  "gh pr merge 3",
  "gh pr comment 3 -b x",
  "gh issue edit 4 --title x",
  "gh issue create -t x -b y",
  "gh api -X POST repos/o/r/issues",
  "gh api repos/o/r/issues -f title=x",
  "gh api --method=DELETE repos/o/r",
  "tee file",
  "sed -i s/a/b/ f",
  "rm f",
  "touch f",
  "bash -c 'git status'",
  "bash <<'E'\ntouch f\nE",
  "eval ls",
  "python3 -c 1",
  "find . -delete",
  "find . -exec rm {} +",
  "sort -o f f",
  "rg --pre ./x y",
  "echo $(touch f)",
  "echo `touch f`",
  "cat <(touch f)",
  "echo x > >(tee f)",
  "ls | xargs rm",
  "timeout 5 git push",
  "GIT_PAGER='touch f' git log",
  "./git status",
  "$X status",
  "ls\ntouch f",
  "ls & touch f",
])("the coordinator may not run %s", (line) => expect(shellProblem(line)).toBeString());

test("a process substitution does not hide a push", () => {
  expect(actionsIn("cat <(git push origin main)", "/w")).toMatchObject([{ kind: "push" }]);
});

test("the log grows by one line for each row, and keeps cells harmless", () => {
  const folder = mkdtempSync(join(tmpdir(), "opencode2-pstack-log-"));
  const file = join(folder, "a/b/decisions.tsv");
  expect(lastRows(file, 3)).toBe("");
  for (const decision of ["one\ttwo\nthree", "=SUM(A1)", "last"]) addRow(file, { phase: "p", decision, why: "w", evidence: "-", result: "ok" });
  const [head, ...rows] = readFileSync(file, "utf8").trimEnd().split("\n");
  expect(head).toBe("ts\tphase\tdecision\twhy\tevidence\tresult");
  expect(rows.map((row) => row.split("\t").slice(2, 5))).toEqual([["one two three", "w", "'-"], ["'=SUM(A1)", "w", "'-"], ["last", "w", "'-"]]);
  expect(lastRows(file, 1)).toBe(`${head}\n${rows[2]}`);
  rmSync(folder, { recursive: true });
});
