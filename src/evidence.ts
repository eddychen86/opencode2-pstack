// Verdicts on pull requests: what a verifier must hand in, and whether a verdict still covers the code.
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, isAbsolute, join, resolve } from "node:path";
import type { Change } from "./github.ts";

const TYPES = { recording: ["webm", "mp4", "mov", "gif"], screenshot: ["png", "jpg", "jpeg", "webp", "gif"], terminal: undefined, "test-output": undefined } as const;
type EvidenceType = keyof typeof TYPES;
/** The evidence that a pass needs, by what the change touches. One of the types is enough. */
const NEEDED = { ui: ["recording", "screenshot"], cli: ["terminal", "recording"], other: ["test-output"] } as const satisfies Record<string, readonly EvidenceType[]>;
type Surface = keyof typeof NEEDED;
const RESULTS = ["PASS", "PASS+NOTES", "FAIL"] as const;

export type Submission = { pr: string; result: (typeof RESULTS)[number]; surface: Surface; report: string; /** What makes it need the user's approval. */ sensitive?: string; evidence: { type: EvidenceType; path: string }[] };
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
    surface: { type: "string", enum: Object.keys(NEEDED), description: "What the change touches. `ui` when any screen changes, `cli` for a command line, `other` for the rest." },
    report: { type: "string", minLength: 1, description: "What you ran, and what you saw. For FAIL, how to see the failure." },
    sensitive: { type: "string", description: "Only when the change alters how people sign in, what they are allowed to do, or how a payment is taken: one sentence on what. A price or a discount is not a payment. The user must then approve it, and nobody can take the mark back." },
    evidence: {
      type: "array",
      description: "Files that show it. A pass needs a recording or a screenshot for `ui`, a terminal log for `cli`, and test output for `other`. The output of a linter or a formatter alone is not evidence.",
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

/** Why this submission does not count, or undefined when it does. */
/** With `needsRecording`, a screenshot is not enough for a user interface. */
export function submissionProblem({ result, surface, evidence }: Submission, needsRecording = false): string | undefined {
  for (const { type, path } of evidence) {
    const file = isAbsolute(path) ? statSync(path, { throwIfNoEntry: false }) : undefined;
    if (!file?.isFile()) return `\`${path}\` is not the absolute path of a file`;
    if (!file.size) return `\`${path}\` is empty`;
    const endings: readonly string[] | undefined = TYPES[type];
    if (endings && !endings.includes(path.split(".").at(-1)!.toLowerCase())) return `\`${path}\` is not a ${type}. Use one of these file types: ${endings.join(", ")}`;
  }
  const needed: readonly EvidenceType[] = needsRecording && surface === "ui" ? ["recording"] : NEEDED[surface];
  if (result !== "FAIL" && !evidence.some(({ type }) => needed.includes(type))) return `a pass on \`${surface}\` needs evidence of the type ${needed.map((type) => `\`${type}\``).join(" or ")}`;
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
