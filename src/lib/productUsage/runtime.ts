import { UsageQueue } from './client';
import type { ProductUsageEvent } from './catalog';
import { createUsageOperation, type UsageOperationAction } from './operations';

let active = false;
const queue = new UsageQueue({
  identity: async () => {
    const { supabase } = await import('../supabase');
    const { data } = await supabase.auth.getSession();
    return { owner: data.session?.user.id ?? null, token: data.session?.access_token ?? null };
  },
  uuid: () => crypto.randomUUID(),
  device: () => window.matchMedia('(pointer: coarse)').matches ? 'phone' : 'computer',
  send: async (batch, token) => {
    const { resolveSupabasePublicConfig } = await import('../supabaseEnv');
    const config = resolveSupabasePublicConfig();
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), 4000);
    try {
      await fetch(`${config.url}/functions/v1/product-usage`, { method: 'POST', signal: abort.signal,
        credentials: 'omit', referrerPolicy: 'no-referrer', headers: { 'Content-Type': 'application/json', Apikey: config.anonKey,
          ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(batch) });
    } finally { clearTimeout(timer); }
  },
});
/** Disabled until both the server collector and the UI are deliberately enabled after review. */
export function bindUsageSession(owner: string | null, ready: boolean): void {
  active = import.meta.env?.VITE_PRODUCT_USAGE === 'on' && ready;
  queue.bind(owner);
  if (!active) queue.clear();
}
export function trackUsage(event: ProductUsageEvent): void { if (active) queue.track(event); }
export function captureUsageScope(): (event: ProductUsageEvent) => void {
  const record = queue.scope();
  return event => { if (active) record(event); };
}
export function flushUsage(): void { if (active) void queue.flush(); }
export function startUsageOperation(action: UsageOperationAction) { return createUsageOperation(action, captureUsageScope()); }
export function clearUsage(): void { active = false; queue.clear(); }
