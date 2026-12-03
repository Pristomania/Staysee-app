/**
 * The daily cap of the reserve on Yandex for the background work (03.12.2026): the setting, the meter that remembers what was spent today and
 * says whether one more paid call may go, and the table that holds the sum.
 * Run: npx tsx --test supabase/functions/_shared/reserveSpend.cases.test.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import {
  BACKGROUND_RESERVE_KIND,
  DEFAULT_RESERVE_DAILY_CAP_RUB,
  createReserveSpendMeter,
  createRpcReserveSpendStore,
  reserveDailyCapUsd,
  type ReserveSpendStore,
} from "./reserveSpend.ts";

const usd = (rub: number) => rub / 90;

function fakeStore(initial = 0, options: { failRead?: boolean; failWrite?: boolean } = {}) {
  let total = initial;
  const calls = { today: 0, add: [] as number[] };
  const store: ReserveSpendStore = {
    async today() { calls.today += 1; if (options.failRead) throw new Error("db down"); return total; },
    async add(_kind, amount) { calls.add.push(amount); if (options.failWrite) throw new Error("db down"); total += amount; return total; },
  };
  return { store, calls, set: (value: number) => { total = value; } };
}

describe("the setting of the cap", () => {
  it("is 300 roubles when nothing is set, and never «no cap» when the setting is wrong", () => {
    assert.equal(DEFAULT_RESERVE_DAILY_CAP_RUB, 300);
    for (const bad of [undefined, null, "", "abc", "0", "-5", "NaN", "Infinity"]) {
      assert.ok(Math.abs(reserveDailyCapUsd(bad as string | null | undefined) - usd(300)) < 1e-9, String(bad));
    }
  });

  it("reads roubles, with a comma too, and gives dollars (the unit of the cost log, 90 roubles a dollar)", () => {
    assert.ok(Math.abs(reserveDailyCapUsd("900") - 10) < 1e-9);
    assert.ok(Math.abs(reserveDailyCapUsd(" 45,5 ") - usd(45.5)) < 1e-9);
  });
});

describe("the meter", () => {
  it("lets a call go while the day's spend is under the cap and stops it at the cap", async () => {
    const { store } = fakeStore(usd(299));
    assert.equal(await createReserveSpendMeter({ store, kind: BACKGROUND_RESERVE_KIND, capUsd: usd(300) }).allowed(), true);
    const full = fakeStore(usd(300));
    assert.equal(await createReserveSpendMeter({ store: full.store, kind: BACKGROUND_RESERVE_KIND, capUsd: usd(300) }).allowed(), false, "at the cap, not over it");
  });

  it("asks the database once in a while, not before every call", async () => {
    let now = 1_000_000;
    const { store, calls } = fakeStore(0);
    const meter = createReserveSpendMeter({ store, kind: "background", capUsd: usd(300), now: () => now, cacheMs: 15_000 });
    await meter.allowed(); await meter.allowed(); await meter.allowed();
    assert.equal(calls.today, 1);
    now += 15_001;
    await meter.allowed();
    assert.equal(calls.today, 2, "the sum is read again after the cache time (this is also how a new day is met)");
  });

  it("counts what it has just spent at once, so a burst of calls cannot run far past the cap before the database is read again", async () => {
    const { store, calls } = fakeStore(usd(290));
    const meter = createReserveSpendMeter({ store, kind: "background", capUsd: usd(300), now: () => 5 });
    assert.equal(await meter.allowed(), true);
    await meter.add(usd(12));
    assert.equal(await meter.allowed(), false, "290 + 12 is over 300, with no new read of the database");
    assert.equal(calls.today, 1);
    assert.deepEqual(calls.add, [usd(12)]);
  });

  it("takes the sum the database returns (other workers add to it too)", async () => {
    const { store, set } = fakeStore(0);
    const meter = createReserveSpendMeter({ store, kind: "background", capUsd: usd(300), now: () => 5 });
    await meter.allowed();
    set(usd(295));
    await meter.add(usd(1));
    assert.equal(await meter.allowed(), true, "296 is under 300");
    await meter.add(usd(5));
    assert.equal(await meter.allowed(), false, "the sum of the database was 301");
  });

  it("lets the work go when the database cannot be read (the memory could not be saved without it anyway), and never throws", async () => {
    const meter = createReserveSpendMeter({ store: fakeStore(0, { failRead: true }).store, kind: "background", capUsd: usd(300) });
    assert.equal(await meter.allowed(), true);
    const broken = createReserveSpendMeter({ store: fakeStore(0, { failWrite: true }).store, kind: "background", capUsd: usd(300) });
    await broken.allowed();
    await assert.doesNotReject(() => broken.add(usd(1)));
  });

  it("ignores amounts that are not money", async () => {
    const { store, calls } = fakeStore(0);
    const meter = createReserveSpendMeter({ store, kind: "background", capUsd: usd(300) });
    for (const bad of [Number.NaN, -1, Number.POSITIVE_INFINITY, 0]) await meter.add(bad);
    assert.deepEqual(calls.add, []);
  });
});

describe("the store over the two functions of the database", () => {
  it("reads and writes through the service client, with the names of the migration", async () => {
    const calls: Array<{ name: string; args: unknown }> = [];
    const client = { rpc: async (name: string, args: unknown) => { calls.push({ name, args }); return { data: name === "reserve_spend_today" ? "1.25" : "2.5", error: null }; } };
    const store = createRpcReserveSpendStore(client);
    assert.equal(await store.today("background"), 1.25);
    assert.equal(await store.add("background", 0.5), 2.5);
    assert.deepEqual(calls, [
      { name: "reserve_spend_today", args: { p_kind: "background" } },
      { name: "record_reserve_spend", args: { p_kind: "background", p_usd: 0.5 } },
    ]);
  });

  it("throws when the database refuses, so the meter can decide", async () => {
    const store = createRpcReserveSpendStore({ rpc: async () => ({ data: null, error: { message: "no" } }) });
    await assert.rejects(() => store.today("background"));
    await assert.rejects(() => store.add("background", 1));
  });
});

describe("migration 155: the table of the day's spend", () => {
  const sql = readFileSync(new URL("../../migrations/20261203040000_155_reserve_spend.sql", import.meta.url), "utf8").replace(/\r\n/g, "\n");

  it("is closed to people: row security on, every right taken away, only the service key reads", () => {
    assert.match(sql, /ALTER TABLE public\.reserve_spend ENABLE ROW LEVEL SECURITY;/);
    assert.match(sql, /REVOKE ALL ON public\.reserve_spend FROM PUBLIC, anon, authenticated, service_role;/);
    assert.match(sql, /GRANT SELECT ON public\.reserve_spend TO service_role;/);
    assert.doesNotMatch(sql, /GRANT[^;]*\b(anon|authenticated|PUBLIC)\b/);
  });

  it("has two functions, both for the service key only, both with a fixed search path", () => {
    for (const name of ["record_reserve_spend\\(text, numeric\\)", "reserve_spend_today\\(text\\)"]) {
      assert.match(sql, new RegExp(`REVOKE ALL ON FUNCTION public\\.${name} FROM PUBLIC, anon, authenticated;`));
      assert.match(sql, new RegExp(`GRANT EXECUTE ON FUNCTION public\\.${name} TO service_role;`));
    }
    assert.equal((sql.match(/SECURITY DEFINER/g) ?? []).length, 2);
    assert.equal((sql.match(/SET search_path = ''/g) ?? []).length, 2);
  });

  it("counts the day by Moscow time, adds in one statement and refuses a bad kind or a bad amount", () => {
    assert.equal((sql.match(/\(now\(\) AT TIME ZONE 'Europe\/Moscow'\)::date/g) ?? []).length, 2);
    assert.match(sql, /ON CONFLICT \(day, kind\) DO UPDATE\s+SET usd = s\.usd \+ EXCLUDED\.usd, calls = s\.calls \+ 1/);
    assert.match(sql, /p_kind !~ '\^\[a-z_\]\{1,24\}\$'/);
    assert.match(sql, /p_usd IS NULL OR p_usd < 0 OR p_usd > 50/);
  });
});
