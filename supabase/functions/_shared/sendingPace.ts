/**
 * How fast one account may send messages: one in four seconds, ten in a minute. A brake against programs and
 * autoclickers, not a limit of a plan.
 *
 * Counted by the account, after the sign-in is checked. Never by the internet address: many people share one (a mobile
 * operator, a home router, a VPN). A flood from an address is the web server's matter.
 *
 * Kept in memory, so each running copy of the function counts for itself; the daily and period limits are the database's.
 */

const WINDOW_MS = 60_000;
const MAX_IN_WINDOW = 10;
const MIN_INTERVAL_MS = 4_000;

const sentAt = new Map<string, number[]>();

export function checkSendingPace(accountId: string, now: number = Date.now()): { allowed: boolean } {
  const recent = (sentAt.get(accountId) ?? []).filter((time) => now - time < WINDOW_MS);
  const last = recent[recent.length - 1];
  if (last !== undefined && now - last < MIN_INTERVAL_MS) return { allowed: false };
  if (recent.length >= MAX_IN_WINDOW) return { allowed: false };

  recent.push(now);
  sentAt.set(accountId, recent);

  // Accounts that have been quiet for a minute are forgotten.
  if (sentAt.size > 2000) {
    for (const [account, times] of sentAt) {
      if (times.every((time) => now - time >= WINDOW_MS)) sentAt.delete(account);
    }
  }
  return { allowed: true };
}
