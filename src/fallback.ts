import { type AvailableModel, FALLBACK, resolveChain } from "./models.ts";

type ModelRef = { readonly id: string; readonly providerID: string; readonly variant?: string };
type Decision = { retry: false } | { retry: true; delay: number };

/** `chain[0]` is the model in use. `since` is the attempt that was its first request in this step. */
export type Route = { chain: string[]; since: number };

/** OpenCode sends at most 11 requests per step, for all models together, and runs no `retry` hook after the last one. */
const REQUESTS_PER_STEP = 11;
const REQUESTS_PER_MODEL = 3;
const LONGEST_WAIT = 30_000;

export const toRef = ({ providerID, id, variant }: ModelRef) => `${providerID}/${id}${variant && variant !== "default" ? `#${variant}` : ""}`;

export function fromRef(ref: string) {
  const [, providerID, id, variant] = ref.match(/^([^/]+)\/([^#]+)(?:#(.+))?$/)!;
  return { providerID, id, ...(variant ? { variant } : {}) };
}

/** A refusal is an answer, so it never moves to another model. Errors outside `provider.` are not the model's. */
export const isModelFailure = (type: string) => type.startsWith("provider.") && type !== "provider.content-filter";

/** The chain for a session that runs on `model`: its own chain, else the `fallback` line, else the chain of the same model at another effort. */
export function findChain(model: string, roles: Map<string, string[]>, available: readonly AvailableModel[]): string[] {
  const resolved = (entries: string[]) => entries.map((entry) => resolveChain(entry, available));
  const chains = resolved([...roles].flatMap(([role, entries]) => (role === FALLBACK ? [] : entries))).filter((chain) => chain.length > 1);
  const general = resolved(roles.get(FALLBACK) ?? []).flat();
  const base = (ref: string) => ref.split("#")[0];
  const rest =
    chains.find(([head]) => head === model)?.slice(1) ??
    (general.length ? general : chains.find(([head]) => base(head) === base(model))?.slice(1)) ??
    [];
  return [model, ...rest.filter((ref) => ref !== model)];
}

/** Whether to leave `chain[0]` after a failure. `attempt` is the number of the request that a retry would send. */
export function shouldMove({ chain, since }: Route, attempt: number, decision: Decision): boolean {
  if (chain.length < 2) return false;
  if (!decision.retry || decision.delay > LONGEST_WAIT) return true;
  const fairShare = Math.floor((REQUESTS_PER_STEP + 1 - since) / chain.length);
  return attempt - since >= Math.max(1, Math.min(REQUESTS_PER_MODEL, fairShare));
}

/** OpenCode's delay grows over the whole step. Count it per model, so the second model does not wait for the first one's failures. */
export function ownDelay({ since }: Route, attempt: number, delay: number, retryAfter = 0): number {
  return Math.min(delay, Math.max(retryAfter, 1000 * 2 ** (attempt - since)));
}
