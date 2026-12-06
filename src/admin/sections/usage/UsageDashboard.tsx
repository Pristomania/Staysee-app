import {useEffect,useMemo,useState} from 'react';
import {useAdmin} from '../../adminContext';
import {Notice} from '../../ui';
import {datePreset,moscowToday} from '../../../lib/productUsage/viewModels';
import {USAGE_SCREENS} from '../../../lib/productUsage/catalog';
import {usageRange,type UsageParams} from '../../../../supabase/functions/_shared/productUsageReport';
import {USAGE_V2_CATALOGUE,usageLabelV2,type UsageMetricV2,type UsageReportV2,type UsageViewV2} from '../../../../supabase/functions/_shared/productUsageReportV2';
import {minuteValue,usageCellsV2,usageCsvV2,tariffComparisonV2,TARIFF_LABELS,primaryUsageValueV2,usageChangeV2,canCompareUsageV2,tariffMetricValueV2,TARIFF_METRICS_V2,isPurchaseUsageRowV2,type TariffMetricV2} from '../../../lib/productUsage/viewModelsV2';

const INPUT='min-w-0 max-w-full rounded border border-neutral-300 bg-white px-2 py-1.5 text-sm';
const VIEWS:[UsageViewV2,string][]=[['overview','Обзор'],['actions','Разделы и кнопки'],['tiers','По тарифам'],['purchase','Покупка и ограничения'],['quality','Качество данных']];
const headers=['Открытия','Нажатия','Завершено','Ошибки','Отмены','Ресурс','Аккаунтов ≈','Запреты / лимиты'];
const AUDIENCES:Record<NonNullable<UsageParams['audience']>,string>={users:'Пользователи',guests:'Гости',technical:'Тесты и служебные',all:'Все'};
type Sort='clicks'|'successes'|'quantity'|'errors'|'users'|'views'|'cancelled'|'blocked';
const quantity=(r:UsageMetricV2|undefined)=>!r?'Нет данных':r.unit==='seconds'?minuteValue(r.quantity):String(primaryUsageValueV2(r)??'Не измеряется');
export function UsageDashboard({onOpenBilling}:{onOpenBilling?:()=>void}={}){
 const {call}=useAdmin();
 const [params,setParams]=useState<UsageParams>(()=>({...datePreset('30'),screen:'',tier:'',device:'',audience:'users',granularity:'day'}));
 const [view,setView]=useState<UsageViewV2>('overview'),[search,setSearch]=useState(''),[sort,setSort]=useState<Sort>('clicks'),[ascending,setAscending]=useState(false),[page,setPage]=useState(0),[tick,setTick]=useState(0);
 const [dates,setDates]=useState(false);
 const [tariffMetric,setTariffMetric]=useState<TariffMetricV2>('primary');
 const [state,setState]=useState<{key:string;data:UsageReportV2|null;error:string|null}>({key:'',data:null,error:null});
 const valid=!!usageRange(params.since,params.until)&&params.until<=moscowToday();
 const key=JSON.stringify({...params,view,tick});
 useEffect(()=>{
  if(!valid)return;
  let active=true;
  const request=JSON.parse(key);delete request.tick;
  void call<UsageReportV2>('product_usage_v2',request).then(r=>{if(active)setState({key,data:r.ok?r.data:null,error:r.ok?null:'Не удалось получить статистику. Данные не заменены нулями.'});})
   .catch(()=>{if(active)setState({key,data:null,error:'Не удалось получить статистику. Попробуй обновить.'});});
  return()=>{active=false;};
 },[call,key,valid]);
 const data=state.key===key?state.data:null,pending=valid&&state.key!==key;
 const range=usageRange(params.since,params.until);
 const clientEnabled=import.meta.env.VITE_PRODUCT_USAGE==='on';
 const comparable=(row:UsageMetricV2)=>!!data&&!!range&&canCompareUsageV2(row,data.meta,range.previousSince)&&(row.source!=='client'||clientEnabled);
 const rows=useMemo(()=>{
  const input=(data?.current??[]).filter(r=>`${usageLabelV2(r.action)} ${USAGE_SCREENS[r.screen]??''}`.toLocaleLowerCase('ru').includes(search.toLocaleLowerCase('ru'))
   &&(view!=='purchase'||isPurchaseUsageRowV2(r)));
  return [...input].sort((a,b)=>{const x=a[sort],y=b[sort];if(x===null||y===null)return x===y?0:x===null?1:-1;return (ascending?1:-1)*(x-y)||a.key.localeCompare(b.key);});
 },[data,search,sort,ascending,view]);
 useEffect(()=>setPage(0),[key,search,sort,ascending]);
 const catalogue=Object.entries(USAGE_V2_CATALOGUE).filter(([id,label])=>(!params.action||params.action===id)&&!id.startsWith('App.')&&`${label} ${id}`.toLocaleLowerCase('ru').includes(search.toLocaleLowerCase('ru')));
 const exportCsv=()=>{
  if(!data)return;
  const exportRows=dates&&params.action?data.timeline:view==='tiers'?[...rows,...data.tiers.filter(r=>rows.some(o=>o.action===r.action&&o.screen===r.screen))]:rows;
  const blob=new Blob([usageCsvV2(exportRows,{...params,'Выборка':AUDIENCES[params.audience??'users'],view,enabled:data.meta.enabled,client_enabled:clientEnabled,complete:data.meta.complete,coverage_since:data.meta.coverage_since??'Нет данных',client_coverage:data.meta.client_v2_coverage_since??'Не подтверждено',server_coverage:data.meta.server_v2_coverage_since??'Не подтверждено',partial_today:data.meta.partial_today})],{type:'text/csv;charset=utf-8'});
  const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='staysee-usage.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),0);
 };
 return <section aria-label="Использование" className="space-y-4 min-w-0">
  <h2 className="text-xl font-medium">Использование приложения</h2>
  <div className="flex flex-wrap gap-2" role="tablist" aria-label="Статистика">
   {VIEWS.map(([id,label])=><button type="button" role="tab" aria-selected={view===id} key={id} onClick={()=>setView(id)} className={`${INPUT} ${view===id?'font-semibold ring-1 ring-neutral-500':''}`}>{label}</button>)}
  </div>
  <div className="grid grid-cols-1 sm:flex sm:flex-wrap items-end gap-3">
   <label>С <input aria-label="Начало периода" className={INPUT} type="date" value={params.since} onChange={e=>setParams(p=>({...p,since:e.target.value}))}/></label>
   <label>По <input aria-label="Конец периода" className={INPUT} type="date" max={moscowToday()} value={params.until} onChange={e=>setParams(p=>({...p,until:e.target.value}))}/></label>
   <button className={INPUT} onClick={()=>setParams(p=>({...p,...datePreset('30')}))}>30 дней</button>
   <label>Раздел <select className={INPUT} value={params.screen} onChange={e=>setParams(p=>({...p,screen:e.target.value}))}><option value="">Все</option>{Object.entries(USAGE_SCREENS).map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>
   <label>Действие <select className={`${INPUT} max-w-full sm:max-w-72`} value={params.action??''} onChange={e=>setParams(p=>({...p,action:e.target.value}))}><option value="">Все действия</option>{Object.entries(USAGE_V2_CATALOGUE).map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>
   <label>Кого учитывать <select className={INPUT} value={params.audience} onChange={e=>setParams(p=>({...p,audience:e.target.value as UsageParams['audience'],tier:''}))}>{Object.entries(AUDIENCES).map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>
   <label>Тариф <select className={INPUT} value={params.tier} onChange={e=>setParams(p=>({...p,tier:e.target.value}))}><option value="">Все тарифы</option>{Object.entries(TARIFF_LABELS).filter(([v])=>params.audience==='all'||params.audience==='technical'||(params.audience==='guests'?v==='visitor':v!=='visitor')).map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>
   <label>Устройство <select className={INPUT} value={params.device} onChange={e=>setParams(p=>({...p,device:e.target.value}))}><option value="">Все</option><option value="phone">Телефон</option><option value="computer">Компьютер</option><option value="unknown">Не определено</option></select></label>
   <button className={INPUT} onClick={()=>setTick(n=>n+1)}>Обновить</button>
  </div>
  <p className="text-sm text-neutral-600">Пользователи — вошедшие аккаунты без технических меток. Гости и известные тесты считаются отдельно. Это не проверка, что за каждым аккаунтом человек.</p>
  {!valid&&<Notice tone="error">Выбери корректный период до 90 дней, без будущих дат.</Notice>}
  {pending&&<p role="status">Загрузка статистики…</p>}
  {state.key===key&&state.error&&<Notice tone="error">{state.error}</Notice>}
  {data&&<>
   {!data.meta.enabled&&<Notice>Сбор выключен. Сохранённые данные показаны только за измеренные периоды; отсутствие событий не означает нулевое использование.</Notice>}
   {data.meta.partial_today&&<p className="text-sm text-neutral-600">Сегодняшний день ещё не завершён. С полным прошлым днём его не сравниваем.</p>}
   {!data.meta.device_supported&&<Notice>Серверные сообщения и минуты не различаются по устройствам. В этом разрезе они не измеряются, а не равны нулю.</Notice>}
   {!data.meta.complete&&<Notice tone="error">Полнота отчёта не подтверждена. Не используйте его как итоговый.</Notice>}
   {view==='overview'&&<UsageOverview data={data}/>}
   {view==='quality'&&<UsageQuality data={data}/>}
   {view==='purchase'&&<><Notice>Нажатие, переход к оплате и подтверждённая покупка — разные показатели. Суммы и возвраты сверяйте в разделе «Платежи» админки. Эти количества не являются персональной воронкой.</Notice>{onOpenBilling&&<button type="button" className={INPUT} onClick={onOpenBilling}>К платежам и возвратам</button>}</>}
   {view!=='quality'&&<>
    <div className="flex flex-wrap gap-2 items-center"><input aria-label="Поиск действия" className={INPUT} placeholder="Найти действие или раздел" value={search} onChange={e=>setSearch(e.target.value)}/>
     <label>Сортировка <select className={INPUT} value={sort} onChange={e=>setSort(e.target.value as Sort)}>{[['clicks','Нажатия'],['successes','Завершено'],['quantity','Ресурс'],['errors','Ошибки'],['users','Пользователи'],['views','Открытия'],['cancelled','Отмены'],['blocked','Запреты / лимиты']].map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>
     {view==='tiers'&&<label>Показатель <select className={INPUT} value={tariffMetric} onChange={e=>setTariffMetric(e.target.value as TariffMetricV2)}>{TARIFF_METRICS_V2.map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>}
     <button className={INPUT} onClick={()=>setAscending(v=>!v)}>{ascending?'По возрастанию':'По убыванию'}</button><button className={INPUT} onClick={exportCsv}>Скачать CSV</button>
     <label><input type="checkbox" checked={dates} onChange={e=>setDates(e.target.checked)}/> По датам</label>
     {dates&&<label>Группировка <select className={INPUT} value={params.granularity} onChange={e=>setParams(p=>({...p,granularity:e.target.value as UsageParams['granularity']}))}><option value="day">День</option><option value="week">Неделя</option><option value="month">Месяц</option></select></label>}
    </div>
    {dates?params.action?<ActionTable rows={[...data.timeline].sort((a,b)=>a.period.localeCompare(b.period))}/>:<p>Для динамики по датам выбери конкретное действие: сообщения, диктовку, озвучку или нужную кнопку.</p>:view==='tiers'?<TariffTable rows={rows.slice(page*50,(page+1)*50)} groups={data.tiers} metric={tariffMetric}/>:<ActionTable rows={rows.slice(page*50,(page+1)*50)} previous={data.previous} comparable={comparable}/>}
    {!rows.length&&<p>За выбранный период зарегистрированных событий нет. Проверьте состояние и начало сбора.</p>}
    <div className="flex items-center gap-3"><button className={INPUT} disabled={page===0} onClick={()=>setPage(p=>p-1)}>Назад</button><span>Страница {page+1} из {Math.max(1,Math.ceil(rows.length/50))}</span><button className={INPUT} disabled={(page+1)*50>=rows.length} onClick={()=>setPage(p=>p+1)}>Дальше</button></div>
    {view==='actions'&&<details><summary>Каталог действий, в том числе без зарегистрированных событий ({catalogue.length})</summary><p className="text-sm text-neutral-600">Отсутствие событий — не доказательство, что кнопку показывали и не нажимали.</p><ul>{catalogue.slice(0,400).map(([id,label])=><li key={id} className="text-sm py-1">{label}</li>)}</ul></details>}
   </>}
  </>}
 </section>;
}

function UsageOverview({data}:{data:UsageReportV2}){
 const find=(action:string)=>data.current.find(r=>r.action===action);
 return <><div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
  {['server.message.saved','server.voice.dictation.seconds','server.voice.speech.seconds'].map(action=><div key={action} className="rounded border p-3"><div className="text-sm text-neutral-600">{usageLabelV2(action)}</div><div className="text-xl mt-1">{quantity(find(action))}</div></div>)}
  <div className="rounded border p-3"><div className="text-sm text-neutral-600">Вошедшие пользователи, чьи действия учтены</div><div className="text-xl mt-1">{data.total?.users===null||data.total?.users===undefined?'Нет оценки':`≈ ${data.total.users}`}</div></div>
 </div><p className="text-sm text-neutral-600">Минуты — обработанный или созданный голос, не время дослушивания. Аккаунты оцениваются по учтённым клиентским событиям: их нельзя складывать по дням и тарифам.</p></>;
}
function UsageQuality({data}:{data:UsageReportV2}){
 const date=(v:string|null)=>v?new Date(v).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'})+' МСК':'Нет данных';
 return <div className="space-y-2"><p>Сбор: {data.meta.enabled?'включён':'выключен'}</p><p>Клиентский сбор в этой сборке: {import.meta.env.VITE_PRODUCT_USAGE==='on'?'включён':'выключен'}</p><p>Первое включение: {date(data.meta.started_at)}</p><p>Непрерывное измерение: {date(data.meta.continuous_since)}</p><p>Подтверждённое покрытие клиента с полного дня: {data.meta.client_v2_coverage_since??'Не подтверждено'}</p><p>Подтверждённое покрытие сервера с полного дня: {data.meta.server_v2_coverage_since??'Не подтверждено'}</p><p>Первый новый серверный показатель (не граница покрытия клиента): {date(data.meta.v2_started_at)}</p><p>Последние принятые данные: {date(data.meta.last_received_at)}</p><p>Приватная детализация тем здесь не выдаётся, в том числе в CSV.</p><p>Клиентские события могут теряться при закрытии страницы или сбое сети. Неизвестные потери и количество отказов приёма не выдаются за измеренные числа. Старые клики и минуты задним числом не восстановлены.</p></div>;
}
function ActionTable({rows,previous,comparable=()=>false}:{rows:UsageMetricV2[];previous?:UsageMetricV2[];comparable?:(row:UsageMetricV2)=>boolean}){
 return <div className="overflow-x-auto max-w-full"><table className="w-full text-sm"><thead><tr><th className="text-left p-2">Раздел / действие</th>{headers.map(h=><th key={h} className="p-2 text-right">{h}</th>)}{previous&&<th className="p-2">К предыдущему периоду</th>}</tr></thead><tbody>{rows.map(r=><tr key={r.key} className="border-t"><td className="p-2">{r.period?`${r.period}${r.partialPeriod?' (часть периода)':''}`:usageLabelV2(r.action)}<div className="text-xs text-neutral-500">{r.period?usageLabelV2(r.action):USAGE_SCREENS[r.screen]??''}</div></td>{usageCellsV2(r).map((cell,i)=><td key={i} className="p-2 text-right whitespace-nowrap">{cell}</td>)}{previous&&<td className="p-2 text-right">{usageChangeV2(r,previous.find(p=>p.action===r.action&&p.screen===r.screen),comparable(r))}</td>}</tr>)}</tbody></table></div>;
}
function TariffTable({rows,groups,metric}:{rows:UsageMetricV2[];groups:UsageMetricV2[];metric:TariffMetricV2}){
 const tiers=Object.keys(TARIFF_LABELS).filter(t=>['free','basic','premium'].includes(t)||groups.some(r=>r.tier===t));
 return <><p className="text-sm text-neutral-600">Общий итог и тарифы рядом. Выбранный показатель: {TARIFF_METRICS_V2.find(([v])=>v===metric)?.[1]}. В основном режиме для кнопок показаны нажатия, для сообщений — сохранения, для голоса — ресурсные минуты. Число людей по тарифам не складывается.</p><div className="overflow-x-auto max-w-full"><table className="w-full text-sm"><thead><tr><th className="p-2 text-left">Раздел / действие</th><th className="p-2">Всего</th>{tiers.map(t=><th className="p-2" key={t}>{TARIFF_LABELS[t]}</th>)}</tr></thead><tbody>{tariffComparisonV2(rows,groups).map(({overall,tiers:values})=><tr className="border-t" key={overall.key}><td className="p-2">{usageLabelV2(overall.action)}<div className="text-xs text-neutral-500">{USAGE_SCREENS[overall.screen]??overall.screen}</div></td><td className="p-2 text-right">{tariffMetricValueV2(overall,metric)}</td>{tiers.map(t=><td className="p-2 text-right" key={t}>{values[t]?tariffMetricValueV2(values[t],metric):'Нет данных'}</td>)}</tr>)}</tbody></table></div></>;
}
