import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createClient } from 'npm:@supabase/supabase-js@2';
import { handleUsage } from '../_shared/productUsage.ts';

Deno.serve(async (req: Request) => {
  const url = Deno.env.get('SUPABASE_URL') ?? '', key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const enabled = Deno.env.get('STAYSEE_PRODUCT_USAGE') === 'on' && !!url && !!key;
  const db = createClient(url || 'http://127.0.0.1', key || 'disabled', { auth: { persistSession: false, autoRefreshToken: false } });
  return handleUsage(req, {
    enabled, secret: Deno.env.get('PRODUCT_USAGE_HASH_SECRET_V1') ?? '',
    // Set by the trusted nginx proxy, never use X-Forwarded-For supplied by a visitor.
    address: req.headers.get('X-Real-IP') ?? 'unknown',
    authenticate: async token => {
      const { data, error } = await db.auth.getUser(token);
      if (error || !data.user) return null;
      const context = await db.rpc('product_usage_context', { p_user_id: data.user.id });
      if (context.error || !context.data) throw new Error('usage_context_unavailable');
      return { id: data.user.id, tier: context.data.tier, technical: context.data.technical === true };
    },
    store: async batch => {
      const result = await db.rpc('record_product_usage', { p_batch: batch.batch_id, p_rate_key: batch.rate_key, p_limit: batch.limit,
        p_device: batch.device, p_tier: batch.tier, p_technical: batch.technical, p_users: batch.users, p_events: batch.events });
      if (result.error) throw new Error('usage_write_failed');
      return result.data === true;
    },
  });
});
