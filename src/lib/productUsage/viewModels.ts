import { USAGE_ACTIONS, USAGE_SCREENS, USAGE_VARIANTS, usageActionScreens } from './catalog';
import { SERVER_USAGE_ACTIONS, type UsageMetric, type UsageParams } from '../../../supabase/functions/_shared/productUsageReport';
import { GUIDE_TOPICS, OPEN_STARTER } from '../conversationGuide';
export type SortMetric = 'period' | 'views' | 'clicks' | 'successes' | 'errors' | 'users' | 'ratio';
export type Preset = 'today' | 'yesterday' | '7' | '30' | 'month' | 'previous-month';
const DAY = 86_400_000;
export function moscowToday(now = new Date()): string { return new Date(+now + 3 * 3600_000).toISOString().slice(0, 10); }
export function datePreset(preset: Preset, now = new Date()): { since: string; until: string } {
  const today = moscowToday(now), timestamp = Date.parse(today);
  const day = (value: number) => new Date(value).toISOString().slice(0, 10);
  if (preset === 'today') return { since: today, until: today };
  if (preset === 'yesterday') return { since: day(timestamp - DAY), until: day(timestamp - DAY) };
  if (preset === 'month') return { since: `${today.slice(0, 7)}-01`, until: today };
  if (preset === 'previous-month') {
    const last = Date.parse(`${today.slice(0, 7)}-01`) - DAY;
    return { since: `${day(last).slice(0, 7)}-01`, until: day(last) };
  }
  return { since: day(timestamp - (Number(preset) - 1) * DAY), until: today };
}
export function errorRatio(row: UsageMetric): number | null {
  if (!errorTracked(row.action)) return null;
  const completed = row.successes + row.errors;
  return completed >= 20 ? row.errors / completed : null;
}
export function compareMetric(current: number, previous: number): { delta: number; percent: number | null } {
  return { delta: current - previous, percent: previous ? (current - previous) / previous * 100 : null };
}
export function usageCatalogueRows(params: Partial<UsageParams>): UsageMetric[] {
  const result: UsageMetric[] = [];
  for (const action of Object.keys(USAGE_ACTIONS)) {
    if (USAGE_VARIANTS[action] || action.startsWith('App.') || /^TariffsScreen\.button\.[123]$/.test(action)) continue;
    if (!params.include_technical && /^(PaymentTestPanel|PurchaseReviewCard)\./.test(action)) continue;
    for (const screen of usageActionScreens(action)) {
      if (screen === 'greeting' || (params.screen && screen !== params.screen) || (params.action && action !== params.action)) continue;
      result.push({ key: `${screen}/${action}`, screen, action, topic: '', example: '', period: '', views: 0, clicks: 0, successes: 0, errors: 0, users: null });
    }
  }
  return result;
}
export function sortedMetrics(rows: UsageMetric[], metric: SortMetric, direction: 'asc' | 'desc'): UsageMetric[] {
  const value = (r: UsageMetric) => metric === 'ratio' ? errorRatio(r) : r[metric];
  return [...rows].sort((a, b) => {
    const x = value(a), y = value(b);
    if (x === null || y === null) return x === y ? a.key.localeCompare(b.key) : x === null ? 1 : -1;
    const difference = typeof x === 'string' && typeof y === 'string' ? x.localeCompare(y) : Number(x) - Number(y);
    return (direction === 'desc' ? -difference : difference) || a.key.localeCompare(b.key);
  });
}
export function metricTitle(r: UsageMetric): string {
  const action = USAGE_ACTIONS[r.action] ?? SERVER_USAGE_ACTIONS[r.action] ?? r.action;
  return r.period || `${USAGE_SCREENS[r.screen] ?? r.screen} · ${action}`;
}
export function completionTracked(action: string): boolean { return action === 'guide.copy' || action.startsWith('server.'); }
export function errorTracked(action: string): boolean { return action === 'guide.copy'; }
export function metricDetail(r: UsageMetric): string {
  if (!r.topic) return '';
  const topic = GUIDE_TOPICS.find(t => t.id === r.topic), example = topic?.situations.find(s => s.id === r.example) ?? (r.example === 'unsure' ? OPEN_STARTER : null);
  return `${topic?.title ?? 'Свободное начало'}${example ? ` · ${example.label}` : ''}`;
}
export interface PresentOptions {
  share?: boolean; totals?: UsageMetric; previous?: (row: UsageMetric) => UsageMetric | undefined; comparison?: boolean; sensitive?: boolean;
}
export function presentUsageRow(r: UsageMetric, options: PresentOptions = {}): string[] {
  const field = (key: 'views' | 'clicks' | 'successes' | 'errors') => {
    if ((!r.period || r.action) && ((key === 'successes' && !completionTracked(r.action)) || (key === 'errors' && !errorTracked(r.action)))) return '—';
    const total = options.totals?.[key] ?? 0;
    return options.share ? total ? `${(r[key] / total * 100).toFixed(1)}% (${r[key]}/${total})` : '—' : String(r[key]);
  };
  const ratio = errorRatio(r), cells = [field('views'), field('clicks'), field('successes'), field('errors'), r.users === null ? '—' : `≈ ${r.users}`,
    !errorTracked(r.action) ? '—' : ratio === null ? 'мало данных' : `${(ratio * 100).toFixed(1)}% (${r.errors}/${r.successes + r.errors})`];
  if (options.comparison) {
    const previous = options.previous?.(r);
    if (options.sensitive && !previous) cells.push('мало данных для сравнения');
    else {
      const key = r.action.startsWith('server.') ? 'successes' : r.action === 'screen.view' ? 'views' : 'clicks';
      const change = compareMetric(r[key], previous?.[key] ?? 0);
      cells.push(change.percent === null ? 'нет базы для сравнения' : `${change.delta > 0 ? '+' : ''}${change.delta} (${change.percent.toFixed(1)}%)`);
    }
  }
  return cells;
}
export function usageCsv(rows: UsageMetric[], meta: Record<string, unknown>, options: PresentOptions = {}): string {
  const escape = (v: unknown) => {
    let s = String(v ?? ''); if (/^[\s\uFEFF]*[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return `"${s.replace(/"/g, '""')}"`;
  };
  const lines: unknown[][] = [['Часовой пояс', 'Europe/Moscow'], ...Object.entries(meta),
    ['Раздел / действие', 'Тема / пример', 'Открытий', 'Нажатий', 'Успешно', 'Ошибок', 'Пользователей ≈', 'Доля ошибок', ...(options.comparison ? ['Изменение основного показателя'] : [])]];
  for (const r of rows) lines.push([metricTitle(r), metricDetail(r), ...presentUsageRow(r, options)]);
  return '\uFEFF' + lines.map(line => line.map(escape).join(';')).join('\r\n');
}
