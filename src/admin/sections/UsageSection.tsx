import { useEffect, useMemo, useState } from 'react';
import {UsageDashboard} from './usage/UsageDashboard';
import { useAdmin } from '../adminContext';
import {PLANS} from '../../lib/plans';
import { describeAdminError } from '../../lib/admin/adminViewModels';
import { Notice } from '../ui';
import { USAGE_SCREENS, USAGE_ACTIONS, USAGE_VARIANTS, usageActionScreens } from '../../lib/productUsage/catalog';
import { datePreset, metricDetail, metricTitle, moscowToday, presentUsageRow, sortedMetrics, usageCatalogueRows, usageCsv, type Preset, type PresentOptions, type SortMetric } from '../../lib/productUsage/viewModels';
import { usageRange, usageCoverageDay, SERVER_USAGE_ACTIONS, type UsageParams, type UsageReport } from '../../../supabase/functions/_shared/productUsageReport';

const INPUT = 'rounded border border-neutral-300 bg-white px-2 py-1.5 text-sm';
const PRESETS: Array<[Preset, string]> = [['today', 'Сегодня'], ['yesterday', 'Вчера'], ['7', '7 дней'], ['30', '30 дней'], ['month', 'Этот месяц'], ['previous-month', 'Прошлый месяц']];
const COLUMNS: Array<[SortMetric, string]> = [['views', 'Открытия'], ['clicks', 'Нажатия'], ['successes', 'Успешно'], ['errors', 'Ошибки'], ['users', 'Людей ≈'], ['ratio', 'Доля ошибок']];

export function UsageSection({onOpenBilling}:{onOpenBilling?:()=>void}={}) {return <UsageDashboard onOpenBilling={onOpenBilling}/>;}
export function LegacyUsageSection() {
  const [params, setParams] = useState<UsageParams>(() => ({ ...datePreset('30'), include_technical: false, screen: '', tier: '', device: '', granularity: 'day' }));
  const valid = usageRange(params.since, params.until) && params.until <= moscowToday();
  return <section aria-label="Использование">
    <h2 className="text-xl font-medium mb-3">Использование</h2>
    <div className="flex flex-wrap gap-2 mb-3">{PRESETS.map(([key, label]) => <button key={key} className={INPUT} onClick={() => setParams(p => ({ ...p, ...datePreset(key) }))}>{label}</button>)}</div>
    <div className="flex flex-wrap items-end gap-3 mb-4">
      <label className="text-sm">С <input aria-label="Начало периода" type="date" className={INPUT} value={params.since} onChange={e => setParams(p => ({ ...p, since: e.target.value }))} /></label>
      <label className="text-sm">По <input aria-label="Конец периода" type="date" max={moscowToday()} className={INPUT} value={params.until} onChange={e => setParams(p => ({ ...p, until: e.target.value }))} /></label>
      <label className="text-sm">Раздел <select className={INPUT} value={params.screen} onChange={e => setParams(p => ({ ...p, screen: e.target.value, action: '' }))}><option value="">Все разделы</option>{Object.entries(USAGE_SCREENS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
      <label className="text-sm min-w-0 w-full sm:w-80">Действие <select aria-label="Действие" className={`${INPUT} block w-full max-w-full`} value={params.action ?? ''} onChange={e => setParams(p => ({ ...p, action: e.target.value }))}><option value="">Все действия</option>{Object.entries({ ...USAGE_ACTIONS, ...SERVER_USAGE_ACTIONS }).filter(([key]) => !USAGE_VARIANTS[key] && (!params.screen || key.startsWith('server.') || usageActionScreens(key).includes(params.screen))).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
      <label className="text-sm">Тариф <select className={INPUT} value={params.tier} onChange={e => setParams(p => ({ ...p, tier: e.target.value }))}>{[['', 'Все тарифы'], ['visitor', 'До входа'], ['free', PLANS.free.label], ['basic', PLANS.basic.label], ['premium', PLANS.premium.label], ['unknown', 'Не определён']].map(([v, label]) => <option key={v} value={v}>{label}</option>)}</select></label>
      <label className="text-sm">Устройство <select className={INPUT} value={params.device} onChange={e => setParams(p => ({ ...p, device: e.target.value }))}>{[['', 'Все устройства'], ['phone', 'Телефон'], ['computer', 'Компьютер'], ['unknown', 'Серверное действие']].map(([v, label]) => <option key={v} value={v}>{label}</option>)}</select></label>
      <label className="text-sm flex gap-2 items-center"><input type="checkbox" checked={params.include_technical} onChange={e => setParams(p => ({ ...p, include_technical: e.target.checked }))} />Включить технические аккаунты</label>
      <label className="text-sm">По <select className={INPUT} value={params.granularity} onChange={e => setParams(p => ({ ...p, granularity: e.target.value as UsageParams['granularity'] }))}><option value="day">дням</option><option value="week">неделям</option><option value="month">месяцам</option></select></label>
    </div>
    {valid ? <UsageResults params={params} /> : <Notice tone="error">Выбери корректный период до 90 дней, без будущих дат.</Notice>}
  </section>;
}
function UsageResults({ params }: { params: UsageParams }) {
  const { call } = useAdmin();
  const key = JSON.stringify(params), [tick, setTick] = useState(0);
  const [state, setState] = useState<{ key: string; tick: number; data: UsageReport | null; error: string | null }>({ key: '', tick: -1, data: null, error: null });
  useEffect(() => {
    let active = true;
    void call<UsageReport>('product_usage', JSON.parse(key)).then(r => {
      if (active) setState({ key, tick, data: r.ok ? r.data : null, error: r.ok ? null : describeAdminError(r.reason) });
    }).catch(() => { if (active) setState({ key, tick, data: null, error: 'Не удалось загрузить статистику.' }); });
    return () => { active = false; };
  }, [call, key, tick]);
  const pending = state.key !== key || state.tick !== tick;
  const empty: UsageReport = { current: [], previous: [], timeline: [], details: [], total: { key: '', screen: '', action: '', topic: '', example: '', period: '', clicks: 0, views: 0, successes: 0, errors: 0, users: null }, previousTotal: { key: '', screen: '', action: '', topic: '', example: '', period: '', clicks: 0, views: 0, successes: 0, errors: 0, users: null }, meta: { started_at: null, last_received_at: null } };
  // Keep the view mounted so refresh/date/filter changes do not discard sorting and search.
  return <UsageReportView data={state.data ?? empty} params={params} onRefresh={() => setTick(n => n + 1)} pending={pending} failure={pending ? null : state.error} />;
}
export function UsageReportView({ data, params, onRefresh, pending = false, failure = null }: { data: UsageReport; params: UsageParams; onRefresh: () => void; pending?: boolean; failure?: string | null }) {
  const [search, setSearch] = useState(''), [view, setView] = useState<'actions' | 'dates' | 'details'>('actions');
  const [sort, setSort] = useState<SortMetric>('clicks'), [direction, setDirection] = useState<'asc' | 'desc'>('desc');
  const [mode, setMode] = useState<'popular' | 'rare' | 'errors'>('popular'), [page, setPage] = useState(0), [all, setAll] = useState(false), [share, setShare] = useState(false);
  const source = view === 'dates' ? data.timeline : view === 'details' ? data.details : data.current;
  const coverageDay=data.meta.coverage_since??usageCoverageDay(data.meta);
  const fullCoverage=data.meta.enabled===true&&coverageDay!==null&&params.since>=coverageDay;
  const rows = useMemo(() => {
    const filled = [...source];
    if (view === 'actions' && fullCoverage) {
      // Actions that fell to zero remain visible and comparable.
      for (const previous of data.previous) if (!filled.some(r => r.key === previous.key)) filled.push({ ...previous, views: 0, clicks: 0, successes: 0, errors: 0, users: null });
    }
    if (view === 'actions' && mode === 'rare' && fullCoverage) {
      for (const row of usageCatalogueRows(params)) if (!filled.some(r => r.key === row.key)) filled.push(row);
    }
    return sortedMetrics(filled.filter(r => (!search || metricTitle(r).toLocaleLowerCase('ru').includes(search.toLocaleLowerCase('ru'))) && (mode !== 'errors' || r.errors > 0)), sort, direction);
  }, [source, view, params, mode, search, sort, direction, data.previous,fullCoverage]);
  const pageSize = all ? 50 : 10, safePage = Math.min(page, Math.max(0, Math.ceil(rows.length / pageSize) - 1));
  const shown = rows.slice(safePage * pageSize, (safePage + 1) * pageSize);
  const range = usageRange(params.since, params.until)!;
  const incomplete = params.until >= moscowToday();
  const collectionDay = data.meta.started_at ? moscowToday(new Date(data.meta.started_at)) : null;
  const coveredPeriod = collectionDay !== null && params.until >= collectionDay;
  const beforeCollection = !fullCoverage || coverageDay===null || range.previousSince < coverageDay;
  const comparison = !incomplete && !beforeCollection && (view !== 'dates' || params.granularity === 'day');
  const presentation: PresentOptions = { share, totals: data.total, comparison, sensitive: view === 'details', previous: r => {
    if (view === 'details') return data.previousDetails?.find(p => p.key === r.key);
    if (view === 'dates') {
      const previousDay = new Date(Date.parse(r.key) - range.days * 86400_000).toISOString().slice(0, 10);
      return data.previousTimeline?.find(p => p.key === previousDay);
    }
    return data.previous.find(p => p.key === r.key);
  } };
  function toggle(column: SortMetric) { setDirection(sort === column && direction === 'desc' ? 'asc' : 'desc'); setSort(column); }
  function download() {
    const url = URL.createObjectURL(new Blob([usageCsv(rows, { ...params, view, search, mode, sort, direction, shares: share, timezone: 'Europe/Moscow', last_received_at: data.meta.last_received_at, comparison_available: comparison }, presentation)], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a'); link.href = url; link.download = `staysee-usage-${params.since}-${params.until}.csv`; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return <div className="space-y-4">
    {pending && <Notice tone="quiet">Загружаем статистику…</Notice>}
    {failure && <Notice tone="error">{failure} Статистика не заменена нулями.</Notice>}
    <div hidden={pending || !!failure}>
    {!data.meta.enabled && <Notice tone="quiet">Сбор статистики выключен. Счётчики ниже не означают, что функциями не пользовались.</Notice>}
    <div className="grid grid-cols-2 md:grid-cols-4 gap-3">{[['Открытий', data.total.views], ['Нажатий', data.total.clicks], ['Успешных действий', data.total.successes], ['Пользователей ≈', data.total.users ?? '—']].map(([label, value]) => <div className="rounded border bg-white p-3" key={label}><div className="text-xs text-neutral-500">{label}</div><div className="text-2xl mt-1">{data.meta.last_received_at && coveredPeriod ? value : '—'}</div></div>)}</div>
    {(!collectionDay || params.since <= collectionDay) && <p className="text-xs text-neutral-500">{collectionDay ? `Сбор начался ${collectionDay}. До этого момента данных нет; первый день может быть неполным.` : 'Сбор ещё не начинался. Прошлые нажатия восстановить нельзя.'}</p>}
    <p className="text-xs text-neutral-500">{params.since} — {params.until}, Москва. По времени получения события. Последний приём: {data.meta.last_received_at ? new Date(data.meta.last_received_at).toLocaleString('ru-RU', { timeZone: 'Europe/Moscow' }) : 'ещё не было'}. При задержке сети день и тариф могут отличаться от момента нажатия.</p>
    <p className="text-xs text-neutral-500">Разные пользователи — приблизительная оценка, без посетителей до входа. Серверные результаты не имеют разбивки по устройствам и оценки уникальных. Этапы не являются связанной воронкой одних и тех же людей.</p>
    {!comparison && <p className="text-xs text-neutral-500">Сравнение недоступно: {incomplete ? 'текущий период ещё не завершён' : beforeCollection ? 'период содержит дни без измерений, перерыв сбора или истёкший срок хранения' : 'сопоставление неполных недель/месяцев не поддерживается; выбери разбивку по дням'}.</p>}
    </div>
    <div className="flex flex-wrap gap-2 items-center">
      <label className="text-sm">Вид <select className={INPUT} value={view} onChange={e => { if (view === 'dates' || e.target.value === 'dates') setSearch(''); setView(e.target.value as typeof view); setPage(0); setSort(e.target.value === 'dates' ? 'period' : 'clicks'); }}><option value="actions">Разделы и кнопки</option><option value="dates">По датам</option><option value="details">Темы и примеры</option></select></label>
      <label className="text-sm">Показать <select className={INPUT} value={mode} onChange={e => { const nextMode = e.target.value as typeof mode; setMode(nextMode); setSort(nextMode === 'errors' ? 'errors' : 'clicks'); setDirection(nextMode === 'rare' ? 'asc' : 'desc'); setPage(0); }}><option value="popular">Популярные</option><option value="rare">Редкие</option><option value="errors">С ошибками</option></select></label>
      <input aria-label={view === 'dates' ? 'Поиск даты' : 'Поиск раздела или кнопки'} className={INPUT} placeholder={view === 'dates' ? 'Найти дату' : 'Найти раздел или кнопку'} value={search} onChange={e => { setSearch(e.target.value); setPage(0); }} />
      <label className="text-sm"><input type="checkbox" checked={share} onChange={e => setShare(e.target.checked)} /> Доли от выбранного итога</label>
      <button className={INPUT} disabled={pending} onClick={onRefresh}>Обновить</button><button className={INPUT} disabled={pending || !!failure} onClick={download}>Скачать CSV</button>
    </div>
    <div hidden={pending || !!failure} className="space-y-4">
    {view === 'details' && <p className="text-sm text-neutral-500">Только темы и примеры с оценкой от 5 пользователей, без фильтра по тарифу/устройству. Малая выборка скрыта также в CSV.</p>}
    {!rows.length ? <Notice tone="quiet">Нет зафиксированных данных по выбранным условиям.</Notice> : <div className="overflow-x-auto rounded border bg-white"><table className="w-full text-sm whitespace-nowrap"><thead><tr className="border-b text-left"><th className="p-3">{view === 'dates' ? <button onClick={() => toggle('period')}>Дата / период ↕</button> : 'Раздел / действие'}</th>{COLUMNS.map(([key, label]) => <th key={key} className="p-3" aria-sort={sort === key ? direction === 'asc' ? 'ascending' : 'descending' : 'none'}><button onClick={() => toggle(key)}>{label} {sort === key ? direction === 'asc' ? '↑' : '↓' : '↕'}</button></th>)}{comparison && <th className="p-3">Основной показатель: к прошлому периоду</th>}</tr></thead><tbody>
      {shown.map(r => {
        return <tr key={r.key} className="border-b last:border-0"><td className="p-3 max-w-[28rem] whitespace-normal">{metricTitle(r)}{r.topic && <span className="block text-xs text-neutral-500">{metricDetail(r)}</span>}</td>
          {presentUsageRow(r, presentation).map((value, i) => <td key={i} className="p-3 tabular-nums">{value}</td>)}</tr>;
      })}
    </tbody></table></div>}
    <div className="flex flex-wrap items-center gap-3 text-sm"><button className={INPUT} onClick={() => { setAll(v => !v); setPage(0); }}>{all ? 'Топ-10' : 'Показать все'}</button><button className={INPUT} disabled={safePage === 0} onClick={() => setPage(safePage - 1)}>Назад</button><span>{rows.length ? safePage * pageSize + 1 : 0}–{Math.min(rows.length, (safePage + 1) * pageSize)} из {rows.length}</span><button className={INPUT} disabled={(safePage + 1) * pageSize >= rows.length} onClick={() => setPage(safePage + 1)}>Дальше</button></div>
    <p className="text-xs text-neutral-500">«—» означает отсутствие измерения или данных до включения сбора. Нулевые строки каталога — «не зафиксировано», не доказанное отсутствие использования. Нажатия, результаты и ошибки — разные показатели. Сравнение: открытия для разделов, успешные завершения для серверных этапов, нажатия для кнопок. Доля ошибок считается только по измеряемым завершениям одной операции; менее 20 — мало данных.</p>
    </div>
  </div>;
}
