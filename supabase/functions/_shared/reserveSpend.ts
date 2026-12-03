/**
 * The daily cap of the reserve on Yandex for the background work (the memory, the short version of long messages), 03.12.2026.
 *
 * On the reserve the memory costs about 0.5 roubles a reply instead of 0.05 (knowledge/yandex-memory-model-choice-2026-12-03.md), and nobody
 * knows how long an outage lasts. So the reserve has a cap for a day, by Moscow time: what it spent is added to the table `reserve_spend`
 * (migration 155), and when the sum reaches the cap the next request is not sent. The memory then fails that run and catches up later (the
 * cursor of the last succeeded run stays), and the owner is told once in half an hour. The reply of the chat is not under this cap: it is the
 * thing people wait for, and the plan of each person has its own ceiling.
 *
 * The setting is STAYSEE_RESERVE_DAILY_CAP_RUB (roubles); the default is 300, about 600 replies a day. A wrong value is the default, never «no cap».
 */

export const RESERVE_DAILY_CAP_ENV = "STAYSEE_RESERVE_DAILY_CAP_RUB";
export const DEFAULT_RESERVE_DAILY_CAP_RUB = 300;
/** The kind the memory and the short versions share in the table. */
export const BACKGROUND_RESERVE_KIND = "background";

const ROUBLES_PER_DOLLAR = 90;
/** How long the sum read from the database is believed. A new day is also met by this reading. */
const DEFAULT_CACHE_MS = 15_000;

/** The cap in dollars (the unit of the cost log) from the setting in roubles. */
export function reserveDailyCapUsd(raw: string | undefined | null): number {
  const roubles = Number(String(raw ?? "").trim().replace(",", "."));
  const value = Number.isFinite(roubles) && roubles > 0 ? roubles : DEFAULT_RESERVE_DAILY_CAP_RUB;
  return value / ROUBLES_PER_DOLLAR;
}

export interface ReserveSpendStore {
  /** What the kind has spent today, in dollars; throws when it cannot be read. */
  today(kind: string): Promise<number>;
  /** Adds one paid call and returns today's sum; throws when it cannot be written. */
  add(kind: string, usd: number): Promise<number>;
}

export interface ReserveSpendMeter {
  /** May one more paid call go? Under the cap: yes. A database that cannot be read does not stop the work. */
  allowed(): Promise<boolean>;
  /** Tells what a paid call cost. Never throws. */
  add(usd: number): Promise<void>;
}

export function createReserveSpendMeter(options: {
  store: ReserveSpendStore;
  kind: string;
  capUsd: number;
  now?: () => number;
  cacheMs?: number;
}): ReserveSpendMeter {
  const now = options.now ?? (() => Date.now());
  const cacheMs = options.cacheMs ?? DEFAULT_CACHE_MS;
  let known: { total: number; at: number } | null = null;

  return {
    async allowed() {
      if (!known || now() - known.at > cacheMs) {
        try {
          known = { total: await options.store.today(options.kind), at: now() };
        } catch (e) {
          // Without the database the memory could not be saved either: the work goes on, and the next call reads again.
          console.warn("[reserveSpend] cannot read the day's spend:", e instanceof Error ? e.message : "unknown");
          return true;
        }
      }
      return known.total < options.capUsd;
    },
    async add(usd) {
      if (!Number.isFinite(usd) || usd <= 0) return;
      // Counted at once: a burst of calls must not run far past the cap before the database is read again.
      if (known) known = { total: known.total + usd, at: known.at };
      try {
        const total = await options.store.add(options.kind, usd);
        if (known && Number.isFinite(total)) known = { total: Math.max(total, known.total), at: now() };
      } catch (e) {
        console.warn("[reserveSpend] cannot write the spend:", e instanceof Error ? e.message : "unknown");
      }
    },
  };
}

/** The two functions of migration 155, called with the service client. */
export function createRpcReserveSpendStore(client: {
  rpc(name: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: { message?: string } | null }>;
}): ReserveSpendStore {
  const number = (value: unknown): number => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  };
  return {
    async today(kind) {
      const { data, error } = await client.rpc("reserve_spend_today", { p_kind: kind });
      if (error) throw new Error(error.message ?? "reserve_spend_today failed");
      return number(data);
    },
    async add(kind, usd) {
      const { data, error } = await client.rpc("record_reserve_spend", { p_kind: kind, p_usd: usd });
      if (error) throw new Error(error.message ?? "record_reserve_spend failed");
      return number(data);
    },
  };
}
