import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createClient } from '@supabase/supabase-js';

describe('product usage aggregates (local database only via run-db-tests)', () => {
  // Mutation, concurrent delivery and exact counter checks live in scripts/product-usage-sql.test.mjs,
  // which owns a new disposable database. This API check never enables collection or leaves aggregate fixtures.
  it('public roles cannot write/read aggregates or invoke service functions', { skip: !process.env.SUPABASE_ANON_KEY }, async () => {
    const visitor = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_ANON_KEY!, { auth: { persistSession: false } });
    assert.ok((await visitor.from('product_usage_daily').select('*')).error);
    assert.ok((await visitor.rpc('product_usage_context', { p_user_id: crypto.randomUUID() })).error);
    assert.ok((await visitor.rpc('admin_product_usage', { p_since: '2026-11-01', p_until: '2026-11-30' })).error);
    assert.ok((await visitor.rpc('admin_product_usage_v2', {p_since:'2026-12-01',p_until:'2026-12-06',p_filters:{}})).error);
    assert.ok((await visitor.rpc('record_product_usage_quantity',{p_user:crypto.randomUUID(),p_action:'server.message.saved',p_quantity:1,p_tier:'premium'})).error);
  });
});
