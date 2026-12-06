import type {UsageMetricV2} from '../../../supabase/functions/_shared/productUsageReportV2';
import {usageLabelV2} from '../../../supabase/functions/_shared/productUsageReportV2';
import {SEMANTIC_USAGE_DEFINITIONS} from '../../../supabase/functions/_shared/productUsageDefinitions';
import {USAGE_SCREENS} from './catalog';
export const TARIFF_LABELS:Record<string,string>={free:'Знакомство',basic:'Стэйси тебя помнит',premium:'Стэйси тебя знает',visitor:'До входа',unknown:'Не определён'};
export function isPurchaseUsageRowV2(row:UsageMetricV2):boolean{
 return row.screen==='tariffs'||row.screen==='access-gate'||row.blocked>0
  ||/^(Billing|Payment|PendingBilling|PurchaseReview|Subscription|Referral|FreeEnd|VoiceMinutesNotice)\./i.test(row.action)
  ||row.action.endsWith('.tariffs')||['server.payment','chat.send.blocked','ProfileScreen.button.2'].includes(row.action);
}
export type TariffMetricV2='primary'|'views'|'clicks'|'successes'|'errors'|'cancelled'|'blocked'|'quantity'|'users';
export const TARIFF_METRICS_V2:[TariffMetricV2,string][]=[['primary','Основной показатель'],['views','Открытия'],['clicks','Нажатия / попытки'],['successes','Завершено'],['errors','Ошибки'],['cancelled','Отмены'],['blocked','Запреты / лимиты'],['quantity','Ресурсные минуты'],['users','Пользователи ≈']];
export function tariffMetricValueV2(row:UsageMetricV2,metric:TariffMetricV2):string{
 if(metric==='primary')return row.unit==='seconds'?minuteValue(row.quantity):String(primaryUsageValueV2(row)??'Не измеряется');
 const index={views:0,clicks:1,successes:2,errors:3,cancelled:4,quantity:5,users:6,blocked:7}[metric];
 return usageCellsV2(row)[index]??'—';
}
export function canCompareUsageV2(row:UsageMetricV2,meta:{enabled:boolean;complete:boolean;partial_today:boolean;coverage_since:string|null;client_v2_coverage_since:string|null;server_v2_coverage_since:string|null},since:string):boolean{
 const sourceStart=row.source==='server'?meta.server_v2_coverage_since:row.source==='client'?meta.client_v2_coverage_since:null;
 return meta.enabled&&meta.complete&&!meta.partial_today&&!!meta.coverage_since&&!!sourceStart&&since>=meta.coverage_since&&since>=sourceStart;
}
export const minuteValue=(seconds:number|null)=>seconds===null?'Не измеряется':`${(seconds/60).toLocaleString('ru-RU',{minimumFractionDigits:2,maximumFractionDigits:2})} мин`;
export function primaryUsageValueV2(row:UsageMetricV2):number|null{return row.unit==='seconds'?row.quantity:row.source==='server'?row.successes:row.action==='screen.view'?row.views:row.clicks;}
export function usageChangeV2(row:UsageMetricV2,previous:UsageMetricV2|undefined,comparable:boolean):string{
 if(!comparable)return 'Несопоставимые периоды';
 const current=primaryUsageValueV2(row),before=previous?primaryUsageValueV2(previous):null;
 if(current===null||before===null||before===0)return 'Нет базы для сравнения';
 const delta=current-before,percent=(delta/before*100).toLocaleString('ru-RU',{minimumFractionDigits:1,maximumFractionDigits:1});
 return `${delta>0?'+':''}${row.unit==='seconds'?minuteValue(delta):delta} (${percent}%)`;
}
export function usageCellsV2(row:UsageMetricV2):string[]{
 const server=row.source==='server',definition=SEMANTIC_USAGE_DEFINITIONS[row.action];
 const completed=definition?.outcomes.includes('success')||row.action==='guide.copy'||server;
 const results=definition?.outcomes.includes('error')||row.action==='guide.copy';
 const number=(n:number|null)=>n===null?'Не измеряется':String(n);
 return [server?'—':String(row.views),server?'—':String(row.clicks),completed&&row.unit!=='seconds'?number(row.successes):'—',
  results?String(row.errors):'—',definition?.outcomes.includes('cancelled')?String(row.cancelled):'—',
  row.unit==='seconds'?minuteValue(row.quantity):'—',row.users===null?'—':`≈ ${row.users}`,definition?.outcomes.includes('blocked')?String(row.blocked):'—'];
}
export function tariffComparisonV2(overall:UsageMetricV2[],groups:UsageMetricV2[]):{overall:UsageMetricV2;tiers:Record<string,UsageMetricV2>}[]{
 const index=new Map<string,Record<string,UsageMetricV2>>();
 for(const r of groups){const key=`${r.screen}/${r.action}`; const entry=index.get(key)??{}; entry[r.tier]=r;index.set(key,entry);}
 return overall.map(r=>({overall:r,tiers:index.get(`${r.screen}/${r.action}`)??{}}));
}
export function usageCsvV2(rows:UsageMetricV2[],meta:Record<string,unknown>):string{
 const escape=(v:unknown)=>{let text=String(v??'');if(/^[\s\uFEFF]*[=+\-@\t\r]/.test(text))text="'"+text;return '"'+text.replace(/"/g,'""')+'"';};
 const lines:unknown[][]=[['Часовой пояс','Europe/Moscow'],...Object.entries(meta),
  ['Раздел','ID раздела','Действие','Период','Неполный период','Уровень строки','Тариф','Источник','Открытия','Нажатия','Завершено','Ошибки','Отмены','Ресурс','Учтённых пользователей ≈','Запреты / лимиты','Ресурс, секунды (без округления до минут)']];
 for(const r of rows)lines.push([USAGE_SCREENS[r.screen]??'',r.screen,usageLabelV2(r.action),r.period,r.period?(r.partialPeriod?'Да':'Нет'):'—',r.tier?'Тариф':'Общий итог',TARIFF_LABELS[r.tier]??'',r.source==='server'?'Сервер':r.source==='client'?'Клиент':'Смешанный',...usageCellsV2(r),r.unit==='seconds'?r.quantity??'Не измеряется':'']);
 return '\uFEFF'+lines.map(line=>line.map(escape).join(';')).join('\r\n');
}
