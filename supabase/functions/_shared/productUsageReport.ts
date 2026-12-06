import { estimateUsers, mergeSketches, type Sketch } from './productUsage.ts';
import { USAGE_ACTIONS, USAGE_SCREENS } from './productUsageCatalog.ts';

export const SERVER_USAGE_ACTIONS: Record<string, string> = {
  'server.registration': 'Аккаунт создан', 'server.first_conversation': 'Первая беседа нового аккаунта',
  'server.first_message': 'Первое сообщение нового аккаунта', 'server.payment': 'Оплата подтверждена и доступ выдан',
};
const DAY = 86_400_000;
/** A partial activation day and any disabled/expired days are not measured zeros. */
export function usageCoverageDay(raw: unknown, nowMs=Date.now()):string|null {
 if(!raw||typeof raw!=='object')return null;
 const meta=raw as Record<string,unknown>;
 if(meta.enabled!==true)return null;
 const start=Object.prototype.hasOwnProperty.call(meta,'continuous_since')?meta.continuous_since:meta.started_at;
 if(typeof start!=='string'||!Number.isFinite(Date.parse(start)))return null;
 const firstFullDay=new Date(Math.floor((Date.parse(start)+3*3600_000)/DAY)*DAY+DAY).toISOString().slice(0,10);
 const retained=new Date(Math.floor((nowMs+3*3600_000)/DAY)*DAY-364*DAY).toISOString().slice(0,10);
 return firstFullDay>retained?firstFullDay:retained;
}
export function validUsageDay(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
}
export function usageRange(since: unknown, until: unknown) {
  if (!validUsageDay(since) || !validUsageDay(until)) return null;
  const days = (Date.parse(until) - Date.parse(since)) / DAY + 1;
  if (days < 1 || days > 90) return null;
  return { since, until, previousSince: new Date(Date.parse(since) - days * DAY).toISOString().slice(0, 10),
    previousUntil: new Date(Date.parse(since) - DAY).toISOString().slice(0, 10), days };
}
export interface UsageParams {
  since: string; until: string; screen?: string; action?: string; tier?: string; device?: string;
  include_technical?: boolean; audience?: 'users' | 'guests' | 'technical' | 'all'; granularity?: 'day' | 'week' | 'month';
}
export interface UsageMetric {
  key: string; screen: string; action: string; topic: string; example: string; period: string;
  views: number; clicks: number; successes: number; errors: number; users: number | null;
}
export interface UsageReport {
  current: UsageMetric[]; previous: UsageMetric[]; timeline: UsageMetric[]; details: UsageMetric[];
  previousTimeline?: UsageMetric[]; previousDetails?: UsageMetric[];
  total: UsageMetric; previousTotal: UsageMetric;
  meta: { started_at: string | null; last_received_at: string | null; enabled?: boolean; continuous_since?:string|null; coverage_since?:string|null };
}
interface Aggregate {
  day: string; screen: string; action: string; outcome: 'view' | 'click' | 'success' | 'error'; topic: string; example: string;
  tier: string; device: string; technical: boolean; version: string; amount: number; users: Sketch;
}
function parseRow(raw: unknown): Aggregate | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>, amount = Number(r.amount);
  if (!validUsageDay(r.day) || typeof r.screen !== 'string' || !Object.prototype.hasOwnProperty.call(USAGE_SCREENS, r.screen)
    || typeof r.action !== 'string' || !(Object.prototype.hasOwnProperty.call(USAGE_ACTIONS, r.action) || Object.prototype.hasOwnProperty.call(SERVER_USAGE_ACTIONS, r.action))
    || !['view', 'click', 'success', 'error'].includes(String(r.outcome)) || !Number.isSafeInteger(amount) || amount < 0) return null;
  if (typeof r.technical !== 'boolean' || typeof r.tier !== 'string' || typeof r.device !== 'string' || typeof r.version !== 'string') return null;
  return { day: r.day, screen: r.screen, action: r.action, outcome: r.outcome as Aggregate['outcome'],
    topic: typeof r.topic === 'string' ? r.topic : '', example: typeof r.example === 'string' ? r.example : '',
    tier: r.tier, device: r.device, technical: r.technical, version: r.version, amount,
    users: r.users && typeof r.users === 'object' && !Array.isArray(r.users) ? mergeSketches([r.users as Sketch]) : {} };
}
function period(day: string, granularity: UsageParams['granularity']): string {
  if (granularity === 'month') return day.slice(0, 7);
  if (granularity === 'week') {
    const d = new Date(day); d.setUTCDate(d.getUTCDate() - (d.getUTCDay() + 6) % 7); return d.toISOString().slice(0, 10);
  }
  return day;
}
function aggregate(rows: Aggregate[], dimensions: (r: Aggregate) => Pick<UsageMetric, 'key' | 'screen' | 'action' | 'topic' | 'example' | 'period'>): UsageMetric[] {
  const groups = new Map<string, { metric: UsageMetric; sketches: Map<string, Sketch[]> }>();
  for (const r of rows) {
    const d = dimensions(r);
    let g = groups.get(d.key);
    if (!g) { g = { metric: { ...d, views: 0, clicks: 0, successes: 0, errors: 0, users: null }, sketches: new Map() }; groups.set(d.key, g); }
    const column = { view: 'views', click: 'clicks', success: 'successes', error: 'errors' } as const;
    g.metric[column[r.outcome]] += r.amount;
    if (Object.keys(r.users).length) {
      const sketches = g.sketches.get(r.version) ?? []; sketches.push(r.users); g.sketches.set(r.version, sketches);
    }
  }
  return [...groups.values()].map(g => ({ ...g.metric,
    users: g.sketches.size === 1 ? Math.round(estimateUsers(mergeSketches([...g.sketches.values()][0]))) : null }));
}
const none = { key: 'total', screen: '', action: '', topic: '', example: '', period: '' };
const empty = (): UsageMetric => ({ ...none, views: 0, clicks: 0, successes: 0, errors: 0, users: null });
export function buildUsageReport(raw: unknown, params: UsageParams): UsageReport {
  const range = usageRange(params.since, params.until);
  if (!range || !raw || typeof raw !== 'object' || !Array.isArray((raw as { rows?: unknown }).rows)) throw new Error('invalid_usage_report');
  const input = raw as { rows: unknown[]; meta?: { started_at?: unknown; last_received_at?: unknown; enabled?: unknown;continuous_since?:unknown } };
  const coverage=usageCoverageDay(input.meta);
  const rows = input.rows.map(parseRow).filter((r): r is Aggregate => !!r)
    .filter(r => (params.include_technical || !r.technical) && (!params.screen || r.screen === params.screen)
      && (!params.action || r.action === params.action)
      && (!params.tier || r.tier === params.tier) && (!params.device || r.device === params.device));
  const current = rows.filter(r => r.day >= range.since && r.day <= range.until);
  const previous = rows.filter(r => r.day >= range.previousSince && r.day <= range.previousUntil);
  const byAction = (r: Aggregate) => ({ key: `${r.screen}/${r.action}`, screen: r.screen, action: r.action, topic: '', example: '', period: '' });
  // Fine-grained sensitive rows are allowed only in an unfiltered, whole-period detail view, and with at least five people.
  const details = !params.tier && !params.device ? aggregate(current.filter(r => !!r.topic), r => ({ ...byAction(r),
    key: `${r.screen}/${r.action}/${r.topic}/${r.example}`, topic: r.topic, example: r.example }))
    .filter(r => r.users !== null && r.users >= 5) : [];
  const previousDetails = !params.tier && !params.device ? aggregate(previous.filter(r => !!r.topic), r => ({ ...byAction(r),
    key: `${r.screen}/${r.action}/${r.topic}/${r.example}`, topic: r.topic, example: r.example })).filter(r => r.users !== null && r.users >= 5) : [];
  const timeline = (items: Aggregate[], since: string, until: string) => aggregate(items, r => ({ ...none, action: params.action ?? '', key: period(r.day, params.granularity), period: period(r.day, params.granularity) })).map(r => {
    if (params.granularity === 'day' || !params.granularity) return r;
    const start = r.key.length === 7 ? `${r.key}-01` : r.key;
    const end = params.granularity === 'week' ? new Date(Date.parse(start) + 6 * DAY).toISOString().slice(0, 10)
      : new Date(Date.UTC(Number(start.slice(0, 4)), Number(start.slice(5, 7)), 0)).toISOString().slice(0, 10);
    return { ...r, period: `${r.period}${since > start || until < end || (coverage!==null&&coverage>start) ? ' (часть периода)' : ''}` };
  });
  return { current: aggregate(current, byAction), previous: aggregate(previous, byAction), details,
    timeline: timeline(current, range.since, range.until), previousTimeline: timeline(previous, range.previousSince, range.previousUntil), previousDetails,
    total: aggregate(current, () => none)[0] ?? empty(), previousTotal: aggregate(previous, () => none)[0] ?? empty(),
    meta: { enabled: input.meta?.enabled === true, started_at: typeof input.meta?.started_at === 'string' ? input.meta.started_at : null,
      continuous_since:typeof input.meta?.continuous_since==='string'?input.meta.continuous_since:null,coverage_since:coverage,
      last_received_at: typeof input.meta?.last_received_at === 'string' ? input.meta.last_received_at : null } };
}
