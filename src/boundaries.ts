// The lines that an agent does not cross alone: sensitive files, and a second pull request for the same bug.

/** Path parts that need the user's approval, before any setting. */
export const SENSITIVE = ["auth", "login", "session", "permission", "payment", "billing", "checkout", ".env*", "secrets", ".github/workflows/", ".opencode/"] as const;

/** Matches an entry anywhere in a path. One that starts with a dot matches only from the start of a name. */
function matcher(entry: string): RegExp {
  // `author` is not `auth`.
  if (entry === "auth") return /auth(?!or(s|ed|ing|ship)?([^a-z]|$))/i;
  const text = entry
    .replace(/[\\^$+?.()|[\]{}]/g, "\\$&")
    .replace(/\*+/g, (stars) => (stars.length > 1 ? ".*" : "[^/]*"));
  return new RegExp(`${entry.startsWith(".") ? "(^|/)" : ""}${text}`, "i");
}

/** The files that this list covers. */
export function sensitiveFiles(files: readonly string[], entries: readonly string[]): string[] {
  const matchers = entries.map(matcher);
  return files.filter((file) => matchers.some((item) => item.test(file)));
}

/** Starts the branch of every pull request that guards against a repeated mistake. */
export const GUARD_PREFIX = "prevent/";

export const isBugFix = (title: string) => /^fix(\([^)]*\))?!?:/i.test(title.trim());

/** The issues that a text closes, such as `Fixes #12`. Links to another repository's issue keep its name. */
export function issuesIn(text: string): string[] {
  const found = [...text.matchAll(/\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\b:?\s+(?:https?:\/\/[^\s/]+\/([\w.-]+\/[\w.-]+)\/issues\/|([\w.-]+\/[\w.-]+)?#)(\d+)/gi)];
  return [...new Set(found.map(([, linked, named, number]) => `${(linked ?? named ?? "").toLowerCase()}#${number}`))];
}

/** The issues of a pull request in this repository. Its title can name one without a keyword, as in `fix: the total (#12)`. */
export function issuesOf({ title, text, repo }: { title: string; text: string; repo?: string }): string[] {
  const own = (issue: string) => (repo && issue.startsWith(`${repo.toLowerCase()}#`) ? issue.slice(repo.length) : issue);
  const named = isBugFix(title) ? [...title.matchAll(/(?<![\w/])#(\d+)/g)].map(([issue]) => issue) : [];
  return [...new Set([...named, ...issuesIn(`${title}\n${text}`).map(own)])];
}
