import { parseUsageEvent, type ProductUsageEvent } from './productUsageCatalog.ts';

export type Sketch = Record<string, number>;
export function hllPosition(bytes: Uint8Array): { index: number; rank: number } {
  const index = (bytes[0] << 4) | (bytes[1] >>> 4);
  let rank = 1;
  for (let bit = 12; bit < 64; bit++) {
    if (bytes[Math.floor(bit / 8)] & (1 << (7 - bit % 8))) break;
    rank++;
  }
  return { index, rank };
}
async function keyedHash(value: string, secret: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(value)));
}
export async function hashUsagePerson(id: string, secret: string): Promise<{ index: number; rank: number }> {
  return hllPosition(await keyedHash(`usage-person-v1:${id}`, secret));
}
export function mergeSketches(sketches: Sketch[]): Sketch {
  const merged: Sketch = {};
  for (const sketch of sketches) for (const [index, rank] of Object.entries(sketch)) {
    if (/^\d+$/.test(index) && Number(index) < 4096 && Number.isInteger(rank) && rank >= 1 && rank <= 53) merged[index] = Math.max(merged[index] ?? 0, rank);
  }
  return merged;
}
export function estimateUsers(sketch: Sketch): number {
  const registers = mergeSketches([sketch]), m = 4096, used = Object.keys(registers).length;
  if (!used) return 0;
  const sum = m - used + Object.values(registers).reduce((n, rank) => n + 2 ** -rank, 0);
  const estimate = (0.7213 / (1 + 1.079 / m)) * m * m / sum;
  return estimate <= 2.5 * m && used < m ? m * Math.log(m / (m - used)) : estimate;
}
export interface UsageBatch { batch_id: string; device: 'phone' | 'computer'; events: ProductUsageEvent[] }
export function parseUsageBatch(input: unknown): UsageBatch | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const b = input as Record<string, unknown>;
  if (Object.keys(b).some(k => !['batch_id', 'device', 'events'].includes(k))) return null;
  if (typeof b.batch_id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(b.batch_id)) return null;
  if (typeof b.device !== 'string' || !['phone', 'computer'].includes(b.device) || !Array.isArray(b.events) || b.events.length < 1 || b.events.length > 20) return null;
  const events = b.events.map(parseUsageEvent);
  if (events.some(e => !e)) return null;
  return { batch_id: b.batch_id, device: b.device as UsageBatch['device'], events: events as ProductUsageEvent[] };
}
export interface UsageIdentity { id: string; tier: string; technical: boolean }
export interface UsageStoreInput {
  batch_id: string; rate_key: string; limit: number; device: UsageBatch['device']; tier: string; technical: boolean;
  users: Sketch; events: ProductUsageEvent[];
}
export interface UsageDeps {
  enabled: boolean; secret: string; address: string;
  authenticate(token: string): Promise<UsageIdentity | null>;
  store(input: UsageStoreInput): Promise<boolean>;
}
const PUBLIC = new Set(['welcome', 'greeting', 'login', 'register', 'reset-password', 'privacy', 'disclaimer', 'terms', 'policy', 'consent','referral-rules']);
const PUBLIC_ACTION = /^(WelcomeScreen|GreetingScreen|LoginScreen|RegisterScreen|ResetPasswordScreen|PasswordRecoveryScreen|PrivacyScreen|PublicLegalLinks|ThemePicker|InterfaceSizePicker|MarketingConsentControl|SmartCaptcha|AndroidAppDownload|AppErrorBoundary|UpdateNotice|EmergencyHelpButton|EmergencyHelpContacts|screenUi)\./;
export async function handleUsage(req: Request, deps: UsageDeps): Promise<Response> {
  const reply = (status: number) => new Response(null, { status, headers: { 'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type, Authorization, Apikey, X-Client-Info', 'Access-Control-Allow-Methods': 'POST, OPTIONS' } });
  if (req.method === 'OPTIONS') return reply(204);
  if (req.method !== 'POST') return reply(405);
  if (!deps.enabled || deps.secret.length < 32) return reply(503);
  try {
    const reader = req.body?.getReader();
    if (!reader) return reply(400);
    const chunks: Uint8Array[] = []; let size = 0;
    try {
      while (true) {
        const chunk = await reader.read(); if (chunk.done) break;
        size += chunk.value.length;
        if (size > 16_384) { await reader.cancel(); return reply(413); }
        chunks.push(chunk.value);
      }
    } finally { reader.releaseLock(); }
    const bytes = new Uint8Array(size); let offset = 0;
    for (const c of chunks) { bytes.set(c, offset); offset += c.length; }
    let raw: unknown;
    try { raw = JSON.parse(new TextDecoder().decode(bytes)); } catch { return reply(400); }
    const batch = parseUsageBatch(raw); if (!batch) return reply(400);
    const authorization = req.headers.get('Authorization');
    let person: UsageIdentity | null = null;
    if (authorization !== null) {
      const token = /^Bearer\s+(\S+)$/i.exec(authorization)?.[1];
      if (!token) return reply(401);
      person = await deps.authenticate(token);
      if (!person) return reply(401);
    }
    if (!person && batch.events.some(e => !PUBLIC.has(e.screen) || (e.action !== 'screen.view' && !PUBLIC_ACTION.test(e.action)))) return reply(400);
    const rate = await keyedHash(`usage-rate-v1:${person ? `user:${person.id}` : `ip:${deps.address}`}`, deps.secret);
    const p = person ? await hashUsagePerson(person.id, deps.secret) : null;
    const accepted = await deps.store({ batch_id: batch.batch_id, rate_key: Array.from(rate, b => b.toString(16).padStart(2, '0')).join(''),
      limit: person ? 120 : 12, device: batch.device, tier: person ? (['free', 'basic', 'premium'].includes(person.tier) ? person.tier : 'unknown') : 'visitor',
      technical: person?.technical ?? false, users: p ? { [p.index]: p.rank } : {}, events: batch.events });
    return reply(accepted ? 204 : 429);
  } catch { return reply(503); } // No request, identity, provider or database error is logged.
}
