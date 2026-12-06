import type {UsageMetricV2} from '../../../supabase/functions/_shared/productUsageReportV2';
import {usageLabelV2} from '../../../supabase/functions/_shared/productUsageReportV2';
import {SEMANTIC_USAGE_DEFINITIONS} from '../../../supabase/functions/_shared/productUsageDefinitions';
export const TARIFF_LABELS:Record<string,string>={free:'Знакомство',basic:'Стэйси тебя помнит',premium:'Стэйси тебя знает',visitor:'До входа',unknown:'Не определён'};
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
  row.unit==='seconds'?minuteValue(row.quantity):'—',row.users===null?'—':`≈ ${row.users}`];
}
export function tariffComparisonV2(overall:UsageMetricV2[],groups:UsageMetricV2[]):{overall:UsageMetricV2;tiers:Record<string,UsageMetricV2>}[]{
 const index=new Map<string,Record<string,UsageMetricV2>>();
 for(const r of groups){const key=`${r.screen}/${r.action}`; const entry=index.get(key)??{}; entry[r.tier]=r;index.set(key,entry);}
 return overall.map(r=>({overall:r,tiers:index.get(`${r.screen}/${r.action}`)??{}}));
}
export function usageCsvV2(rows:UsageMetricV2[],meta:Record<string,unknown>):string{
 const escape=(v:unknown)=>{let text=String(v??'');if(/^[\s\uFEFF]*[=+\-@\t\r]/.test(text))text="'"+text;return '"'+text.replace(/"/g,'""')+'"';};
 const lines:unknown[][]=[['Часовой пояс','Europe/Moscow'],...Object.entries(meta),
  ['Действие','Период','Уровень строки','Тариф','Источник','Открытия','Нажатия','Завершено','Ошибки','Отмены','Ресурс','Учтённых пользователей ≈']];
 for(const r of rows)lines.push([usageLabelV2(r.action),r.period,r.tier?'Тариф':'Общий итог',TARIFF_LABELS[r.tier]??'',r.source==='server'?'Сервер':r.source==='client'?'Клиент':'Смешанный',...usageCellsV2(r)]);
 return '\uFEFF'+lines.map(line=>line.map(escape).join(';')).join('\r\n');
}
