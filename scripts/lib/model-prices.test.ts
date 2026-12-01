/**
 * The price table has a plain-JavaScript twin (scripts/lib/model-prices.generated.mjs) for the server, whose Node cannot read the
 * TypeScript file: its scripts wrote every paid call down at 0 roubles (found 30.11.2026). The twin is made from the table by
 * scripts/build-model-prices.mjs; here it is checked to be up to date and to count the same.
 * Run: npx tsx --test scripts/lib/model-prices.test.ts
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import { renderModelPrices } from '../build-model-prices.mjs';
import * as plain from './model-prices.generated.mjs';
import { loadPricingWithFallback } from './off-app-usage-log.mjs';
import * as typed from '../../supabase/functions/_shared/openRouterPricing.ts';

describe('the price table for the server', () => {
  it('is the file the generator makes from the table now', () => {
    assert.equal(readFileSync(new URL('./model-prices.generated.mjs', import.meta.url), 'utf8').replace(/\r\n/g, '\n'), renderModelPrices(typed.OPENROUTER_MODEL_PRICING, typed.NIGHT_PRICING));
  });

  it('counts the same as the app for every model of the table, a model it does not know and a given cost', () => {
    const models = [...Object.keys(typed.OPENROUTER_MODEL_PRICING), 'some/model-nobody-priced', ' Qwen/Qwen3.5-397B-A17B '];
    // Day and night by Moscow time (UTC+3): 14:00 and 23:00.
    for (const at of [new Date(Date.UTC(2026, 11, 2, 11)), new Date(Date.UTC(2026, 11, 2, 20))]) {
      for (const model of models) {
        for (const [input, output] of [[12_600, 220], [1, 1], [0, 0]]) {
          assert.equal(plain.calculateCostFromTokens(model, input, output, at), typed.calculateCostFromTokens(model, input, output, at), model);
          assert.equal(plain.resolveRequestCost(model, {}, input, output, at), typed.resolveRequestCost(model, {}, input, output, at), model);
        }
      }
    }
    assert.equal(plain.resolveRequestCost('x', { cost: 0.5 }, 1, 1), 0.5);
  });
});

describe('a script run where the TypeScript table cannot be read', () => {
  it('takes the plain twin and counts a real cost instead of 0', async () => {
    const pricing = await loadPricingWithFallback(async () => { throw new Error('Unknown file extension ".ts"'); });
    const cost = pricing.resolveRequestCost('deepseek-ai/DeepSeek-V4-Pro', {}, 12_600, 220, new Date(Date.UTC(2026, 11, 2, 11)));
    assert.ok(cost > 0.02 && cost < 0.05, `about 0.027 dollars, got ${cost}`);
  });

  it('prefers the TypeScript table when it can be read', async () => {
    const marker = { resolveRequestCost: () => 42 };
    assert.equal((await loadPricingWithFallback(async () => marker)).resolveRequestCost(), 42);
  });
});
