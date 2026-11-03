/**
 * App-level log context (copy-on-write key/value map).
 *
 * React Native runs all JS on one thread with no async-local storage, so a
 * single shared map can't safely hold per-request values while several
 * requests are in flight. This map is for values that are the same for the
 * whole app session — session_id, user_id, app_id, org_id. Per-request
 * fields (request_id) go on a child logger: `log.child({ request_id })`.
 */

export type LogContext = Readonly<Record<string, string>>;

export const KNOWN_FIELDS = ['request_id', 'session_id', 'user_id', 'app_id', 'org_id'] as const;

let current: LogContext = {};

/** Copies the map, applies the values (as strings; null/empty removes the
 *  key) and stores the new copy — the previous map is never mutated. */
export function setContext(values: Record<string, unknown>): void {
  const next: Record<string, string> = { ...current };
  for (const [key, value] of Object.entries(values)) {
    const str = value == null ? '' : String(value);
    if (str === '') delete next[key];
    else next[key] = str;
  }
  current = next;
}

/** Known fields first (request_id, session_id, user_id, app_id, org_id),
 *  then the rest alphabetically. */
export function getContext(extra?: Record<string, string>): [string, string][] {
  const merged: Record<string, string> = extra ? { ...current, ...extra } : current;
  const out: [string, string][] = [];
  for (const key of KNOWN_FIELDS) {
    if (merged[key]) out.push([key, merged[key]]);
  }
  const known = new Set<string>(KNOWN_FIELDS);
  for (const key of Object.keys(merged).sort()) {
    if (!known.has(key) && merged[key]) out.push([key, merged[key]]);
  }
  return out;
}

export function clearContext(): void {
  current = {};
}
