export type AvailableModel = {
  readonly id: string;
  readonly providerID: string;
  readonly variants: readonly { readonly id: string }[];
};

/** The line of the models file for sessions whose model starts no chain, such as the main session. */
export const FALLBACK = "fallback";
/** The role of the coordinator. pstack's skills have no default for it, so without a value it keeps the session's model. */
export const COORDINATOR_ROLE = "coordinator";
const INHERIT = "inherit-parent";
const EFFORTS = ["low", "medium", "high", "xhigh"];

/** The `role: value, value` lines of a models file, or of the rule shape in setup-pstack's SKILL.md. */
export function parseRoles(text: string): Map<string, string[]> {
  const rule = text.includes("# budget:") ? text.slice(text.lastIndexOf("# budget:")).split("```")[0] : text;
  const lines = [...rule.matchAll(/^([a-z][a-z, -]*): *(\S.*)$/gm)];
  return new Map(lines.map(([, role, value]) => [role, value.split(",").map((slug) => slug.trim()).filter(Boolean)]));
}

const chainOf = (entry: string) => entry.split(/->|→/).map((slug) => slug.trim()).filter(Boolean);
/** False for `inherit-parent`, also with the reason after it, which can name a model. */
export const isModel = (resolved: string) => !resolved.startsWith(INHERIT);
const isAlias = (slug: string) => slug === INHERIT || slug === "auto";

/** The models of one seat, `A -> B -> C`, in the order to try them. Skips the ones this machine does not have. */
export function resolveChain(entry: string, available: readonly AvailableModel[]): string[] {
  const models = chainOf(entry).map((slug) => resolveRole(slug, available));
  const usable = models.filter((model) => !model.startsWith(INHERIT));
  return isAlias(chainOf(entry)[0]) || !usable.length ? models.slice(0, 1) : [...new Set(usable)];
}

/** What the user has to fix in the models file, because the role list alone would hide it. */
export function findProblems(roles: Map<string, string[]>, available: readonly AvailableModel[]): string[] {
  const problems: string[] = [];
  const chains = new Map<string, string>();
  for (const [role, entries] of roles) {
    for (const entry of entries) {
      const slugs = chainOf(entry);
      for (const slug of slugs) {
        const [ref, variant] = slug.split("#");
        const model = available.find((item) => `${item.providerID}/${item.id}` === ref);
        if (model && variant && !model.variants.some((item) => item.id === variant)) {
          const known = model.variants.map((item) => item.id).join(", ") || "none";
          problems.push(`${role}: \`${ref}\` has no variant \`${variant}\`, so it runs at its default. Its variants: ${known}.`);
        }
        if (slugs.length === 1) continue;
        if (isAlias(slug)) problems.push(`${role}: \`${slug}\` cannot be part of a chain. Use a \`fallback\` line instead.`);
        else if (resolveRole(slug, available).startsWith(INHERIT)) problems.push(`${role}: \`${slug}\` is not available here, so the chain skips it.`);
      }
      const [head, ...rest] = resolveChain(entry, available);
      if (role === FALLBACK || !rest.length) continue;
      if ((chains.get(head) ?? rest.join()) !== rest.join()) problems.push(`${role}: another role already has a different chain for \`${head}\`, and that one is used.`);
      else chains.set(head, rest.join());
    }
  }
  return problems;
}

/** Turns a Cursor slug or an OpenCode model reference into something `subagent` accepts on this machine. */
export function resolveRole(slug: string, available: readonly AvailableModel[]): string {
  if (isAlias(slug)) return INHERIT;
  const missing = `${INHERIT} (${slug} is not available here)`;
  if (slug.includes("/")) {
    const [ref, variant] = slug.split("#");
    const model = available.find((item) => `${item.providerID}/${item.id}` === ref);
    return model ? withVariant(model, variant) : missing;
  }
  const fast = slug.endsWith("-fast");
  const parts = slug.replace(/-fast$/, "").split("-");
  const effort = EFFORTS.includes(parts.at(-1) ?? "") ? parts.pop() : undefined;
  const base = parts.join("-");
  const named = (id: string) => available.find((item) => normalize(item.id) === normalize(id));
  const model = (fast && named(`${base}-fast`)) || named(base);
  return model ? withVariant(model, effort) : missing;
}

function withVariant(model: AvailableModel, variant: string | undefined): string {
  const ref = `${model.providerID}/${model.id}`;
  return variant && model.variants.some((item) => item.id === variant) ? `${ref}#${variant}` : ref;
}

function normalize(id: string) {
  return id.split("/").at(-1)!.replaceAll(".", "-");
}
