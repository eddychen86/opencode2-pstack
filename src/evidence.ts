// Verdicts on pull requests: what a verifier must hand in, and whether a verdict still covers the code.
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, isAbsolute, join, resolve } from "node:path";
import type { Change } from "./github.ts";
import type { Gate } from "./settings.ts";

const TYPES = { recording: ["webm", "mp4", "mov", "gif"], screenshot: ["png", "jpg", "jpeg", "webp", "gif"], terminal: undefined, "test-output": undefined, bombadil: undefined } as const;
type EvidenceType = keyof typeof TYPES;
/** The evidence that a pass needs, by what the change touches. One of the types is enough. */
const NEEDED = { ui: ["recording", "screenshot"], cli: ["terminal", "recording"], other: ["test-output"] } as const satisfies Record<string, readonly EvidenceType[]>;
type Surface = keyof typeof NEEDED;
const RESULTS = ["PASS", "PASS+NOTES", "FAIL"] as const;

/** Violations of the project's linter. `base` can be missing when the head has none. */
type Lint = { command: string; base?: number; head: number; /** Rules that the change turns off without a reason. */ silenced: string[]; /** How the change weakens the rules. */ weakened?: string };
export type Submission = { pr: string; result: (typeof RESULTS)[number]; surface: Surface; report: string; /** What makes it need the user's approval. */ sensitive?: string; /** Why a user interface has no recording. */ noRecording?: string; /** What Bombadil found, or why it did not run. */ bombadil?: string; lint?: Lint; /** Why the linter did not run. */ noLint?: string; evidence: { type: EvidenceType; path: string }[] };
export type Verdict = Omit<Submission, "pr" | "evidence"> & {
  sha: string;
  patch: string;
  base: string;
  sessionID: string;
  model?: string;
  at: string;
  evidence: { type: EvidenceType; path: string; sha256: string }[];
};

export const SUBMISSION = {
  type: "object",
  additionalProperties: false,
  required: ["pr", "result", "surface", "report", "evidence"],
  properties: {
    pr: { type: "string", description: "The pull request's number or URL, or the `branch:<name>` that your brief gives." },
    result: { type: "string", enum: [...RESULTS] },
    surface: { type: "string", enum: Object.keys(NEEDED), description: "What the change touches, not how you checked it. `ui` when any screen changes, also when you could not open it, `cli` for a command line, `other` for the rest." },
    report: { type: "string", minLength: 1, description: "What you ran, and what you saw. For FAIL, how to see the failure." },
    sensitive: { type: "string", description: "Only when the change alters how people sign in, what they are allowed to do, or how a payment is taken: one sentence on what. A price or a discount is not a payment. The user must then approve it, and nobody can take the mark back." },
    noRecording: { type: "string", minLength: 1, description: "Only for `ui` without a recording: one sentence on why it was not possible. That other checks were enough is no reason. The user sees it. Without a screenshot too, a log of what you ran instead is enough." },
    bombadil: { type: "string", minLength: 1, description: "Only when `This session` says that Bombadil is on: what it found and how to see it, or why it did not run. It does not decide the result." },
    lint: {
      type: "object",
      description: "Only when `This session` says that lint violations must not increase: what the project's own linter counts, errors and warnings together.",
      additionalProperties: false,
      required: ["command", "head", "silenced"],
      properties: {
        command: { type: "string", minLength: 1, description: "The command that you ran on both commits." },
        base: { type: "integer", minimum: 0, description: "Violations before the change. Needed unless the head has none." },
        head: { type: "integer", minimum: 0, description: "Violations at the head commit." },
        silenced: { type: "array", items: { type: "string" }, description: "Each comment in the change that turns a rule off without giving a reason, as `file:line`. Empty when there is none." },
        weakened: { type: "string", minLength: 1, description: "Only when the change removes or loosens a rule, or leaves files out of the linter: one sentence on what. The user must then approve the merge." },
      },
    },
    noLint: { type: "string", minLength: 1, description: "Only instead of `lint`: one sentence on why the linter did not run, such as that the project has none. The user sees it." },
    evidence: {
      type: "array",
      description: "Files that show it. A pass needs a recording or a screenshot for `ui`, a terminal log for `cli`, and test output for `other`. `bombadil` is for its output and traces, and is not enough for a pass. The output of a linter or a formatter alone is not evidence.",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["type", "path"],
        properties: { type: { type: "string", enum: Object.keys(TYPES) }, path: { type: "string", description: "Absolute path." } },
      },
    },
  },
};

export const isPass = ({ result }: Pick<Verdict, "result">) => result !== "FAIL";
const hash = (path: string) => createHash("sha256").update(readFileSync(path)).digest("hex");

/** Why this submission does not count, or undefined when it does. With `needsRecording`, only a recording is enough for a user interface. Otherwise a reason for having none lets a log stand in, as on a computer without a browser. */
export function submissionProblem({ result, surface, evidence, noRecording }: Submission, needsRecording = false): string | undefined {
  for (const { type, path } of evidence) {
    const file = isAbsolute(path) ? statSync(path, { throwIfNoEntry: false }) : undefined;
    if (!file?.isFile()) return `\`${path}\` is not the absolute path of a file`;
    if (!file.size) return `\`${path}\` is empty`;
    const endings: readonly string[] | undefined = TYPES[type];
    if (endings && !endings.includes(path.split(".").at(-1)!.toLowerCase())) return `\`${path}\` is not a ${type}. Use one of these file types: ${endings.join(", ")}`;
  }
  const needed: readonly EvidenceType[] = needsRecording && surface === "ui" ? ["recording"] : surface === "ui" && noRecording ? [...NEEDED.ui, "terminal", "test-output"] : NEEDED[surface];
  if (result !== "FAIL" && !evidence.some(({ type }) => needed.includes(type))) return `a pass on \`${surface}\` needs evidence of the type ${needed.map((type) => `\`${type}\``).join(" or ")}`;
}

const SCREEN = /\.(html?|css|s[ac]ss|less|vue|svelte|astro|[jt]sx)$/i;
const NO_SCREEN = /(^|\/)(__tests__|tests?|e2e|fixtures?|docs)\/|\.(test|spec|stories)\.\w+$/i;

/** Why this pass does not count when it calls a change to a screen something else, which would skip the recording. Some verifiers do that to save work, so the files decide. */
export function surfaceProblem({ result, surface }: Submission, files: readonly string[]): string | undefined {
  if (result === "FAIL" || surface === "ui") return;
  const file = files.find((path) => SCREEN.test(path) && !NO_SCREEN.test(path));
  if (file) return `it changes \`${file}\`, which is part of a user interface, so its surface is \`ui\`. Use the change in a browser and do the checks for user interfaces first. Only when that is not possible, say why in \`noRecording\``;
}

/** What a pass on a user interface still has to say about the checks that are on. An answer is enough, so a missing tool never stops a pass. */
export function missingAnswer({ result, surface, evidence, noRecording, bombadil }: Submission, { uiRecording, bombadil: usesBombadil }: Pick<Gate, "uiRecording" | "bombadil">): string | undefined {
  if (result === "FAIL" || surface !== "ui") return;
  if (uiRecording && !noRecording && !evidence.some(({ type }) => type === "recording")) return "it has no recording. Add one, or say in `noRecording` why there is none";
  if (usesBombadil && !bombadil) return "`gate.bombadil` is on. Say in `bombadil` what it found, or why it did not run";
}

/** Why a pass does not count while lint violations must not increase, or undefined when it does. */
export function lintProblem({ result, lint, noLint }: Submission): string | undefined {
  if (result === "FAIL" || (!lint && noLint)) return;
  if (!lint) return "`gate.noNewLintViolations` is on. Give the counts in `lint`, or say in `noLint` why the linter did not run";
  const { base, head, silenced } = lint;
  if (head && base === undefined) return "`lint.base` is missing, so nobody can tell whether the violations increased";
  if (head > (base ?? head)) return `the change raises the lint violations from ${base} to ${head}, so it cannot pass. Record a FAIL that names the new ones`;
  if (silenced.length) return `the change turns lint rules off without a reason (${silenced.join(", ")}), so it cannot pass. Record a FAIL that names them`;
}

/** Copies the evidence out of the worktree, so it outlives it. */
export function keepEvidence(folder: string, evidence: Submission["evidence"]): Verdict["evidence"] {
  mkdirSync(folder, { recursive: true });
  return evidence.map(({ type, path }, index) => {
    const kept = join(folder, `${index + 1}-${basename(path)}`);
    copyFileSync(path, kept);
    return { type, path: kept, sha256: hash(kept) };
  });
}

export const evidenceFolder = (data: string, { repo, number }: Pick<Change, "repo" | "number">, at: string) =>
  resolve(data, "opencode2-pstack", repo, "evidence", typeof number === "number" ? `pr-${number}` : number.replace(/[^\w.-]+/g, "-"), at.replace(/[:.]/g, "-"));

export const writeRecord = (folder: string, verdict: Verdict) => writeFileSync(join(folder, "verdict.json"), `${JSON.stringify(verdict, null, 2)}\n`);

/** The newest verdict on this content. A verdict on other content does not count. */
export const currentVerdict = (verdicts: readonly Verdict[], { patch }: Pick<Change, "patch">) =>
  verdicts.filter((verdict) => verdict.patch === patch).sort((a, b) => a.at.localeCompare(b.at)).at(-1);

export function evidenceProblem({ evidence }: Verdict): string | undefined {
  for (const { path, sha256 } of evidence) {
    if (!existsSync(path)) return `its evidence \`${path}\` is gone`;
    if (hash(path) !== sha256) return `its evidence \`${path}\` was changed after the verdict`;
  }
}
