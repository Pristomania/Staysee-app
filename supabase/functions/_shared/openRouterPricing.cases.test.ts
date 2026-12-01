/**
 * Cloud.ru's night tariff, 22:00-07:00 Moscow time, counts in the cost of a call (02.12.2026; its answer of 30.11.2026).
 * Run: npx tsx supabase/functions/_shared/openRouterPricing.cases.test.ts
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { calculateCostFromTokens, isCloudruNight, resolveRequestCost } from "./openRouterPricing.ts";

const V4 = "deepseek-ai/DeepSeek-V4-Pro";
/** A moment by Moscow time (UTC+3). */
const moscow = (hour: number, minute = 0) => new Date(Date.UTC(2026, 11, 2, hour - 3, minute));

describe("the night of Cloud.ru", () => {
  it("is from 22:00 to 07:00 Moscow time", () => {
    assert.deepEqual(
      [[21, 59], [22, 0], [0, 30], [6, 59], [7, 0], [12, 0]].map(([h, m]) => isCloudruNight(moscow(h, m))),
      [false, true, true, true, false, false],
    );
  });

  it("makes a reply cheaper by the tariff: 122 / 292.80 roubles a million instead of 183 / 732", () => {
    const day = calculateCostFromTokens(V4, 12_663, 93, moscow(14));
    const night = calculateCostFromTokens(V4, 12_663, 93, moscow(23));
    assert.ok(Math.abs(day * 90 - 2.39) < 0.01, `day ≈ 2.39 roubles, got ${day * 90}`);
    assert.ok(Math.abs(night * 90 - 1.57) < 0.01, `night ≈ 1.57 roubles, got ${night * 90}`);
  });

  it("changes nothing for a model that has no night price, nor for a cost the provider states", () => {
    assert.equal(calculateCostFromTokens("openai/gpt-oss-120b", 1000, 100, moscow(23)), calculateCostFromTokens("openai/gpt-oss-120b", 1000, 100, moscow(14)));
    assert.equal(resolveRequestCost(V4, { cost: 0.5 }, 12_663, 93, moscow(23)), 0.5);
  });
});
