/**
 * Who may run a maintenance function (backfill-conversation-summaries, consolidate-user-life-memory): whoever sends the
 * server key of the database or the maintenance secret, whole. A token is never believed for what it says about itself:
 * until 29.11.2026 any home-made one with «service_role» inside was let in.
 */
export interface OpsKeys {
  serviceKey: string | undefined;
  opsSecret: string | undefined;
}

/** Compares without stopping at the first difference. An unset expected value matches nothing. */
function matches(given: string | null, expected: string | undefined): boolean {
  const want = expected?.trim() ?? "";
  const got = given?.trim() ?? "";
  if (!want || !got) return false;
  let different = want.length ^ got.length;
  for (let i = 0; i < want.length; i++) different |= want.charCodeAt(i) ^ got.charCodeAt(i % got.length);
  return different === 0;
}

export function isOpsRequest(req: Request, keys: OpsKeys): boolean {
  if (matches(req.headers.get("X-Backfill-Secret"), keys.opsSecret)) return true;
  const bearer = /^Bearer\s+(\S+)\s*$/i.exec(req.headers.get("Authorization") ?? "")?.[1] ?? null;
  return matches(bearer, keys.serviceKey) || matches(req.headers.get("apikey"), keys.serviceKey);
}
