import {usageRange,usageCoverageDay,SERVER_USAGE_ACTIONS,type UsageParams} from './productUsageReport.ts';
import {USAGE_ACTIONS,USAGE_SCREENS} from './productUsageCatalog.ts';
import {estimateUsers,type Sketch} from './productUsage.ts';
export const RESOURCE_USAGE_ACTIONS: Record<string,string> = {
 'server.message.saved':'Сохранённые сообщения',
 'server.voice.dictation.seconds':'Диктовка: обработанный голос',
 'server.voice.speech.seconds':'Озвучка: созданный голос',
};
export const USAGE_V2_CATALOGUE:Record<string,string>={...USAGE_ACTIONS,...SERVER_USAGE_ACTIONS,...RESOURCE_USAGE_ACTIONS};
export type UsageViewV2='overview'|'actions'|'tiers'|'purchase'|'quality';
export interface UsageMetricV2 {
 key:string;screen:string;action:string;tier:string;period:string;partialPeriod?:boolean;source:'client'|'server'|'mixed';unit:'count'|'seconds';
 views:number;clicks:number;successes:number|null;errors:number;cancelled:number;blocked:number;quantity:number|null;users:number|null;
}
export interface UsageReportV2 {
 current:UsageMetricV2[];previous:UsageMetricV2[];tiers:UsageMetricV2[];previousTiers:UsageMetricV2[];timeline:UsageMetricV2[];previousTimeline:UsageMetricV2[];
 total:UsageMetricV2|null;previousTotal:UsageMetricV2|null;
 meta:{enabled:boolean;started_at:string|null;continuous_since:string|null;last_received_at:string|null;v2_started_at:string|null;coverage_since:string|null;
  complete:boolean;device_supported:boolean;sensitive_details:false;partial_today:boolean;client_v2_coverage_since:string|null;server_v2_coverage_since:string|null};
 // Source coverage is a release confirmation, not the timestamp of an arbitrary first event.
}
const own=(o:object,k:string)=>Object.prototype.hasOwnProperty.call(o,k);
export function usageLabelV2(action:string):string {return USAGE_ACTIONS[action]??RESOURCE_USAGE_ACTIONS[action]??SERVER_USAGE_ACTIONS[action]??action;}
export function buildUsageReportV2(raw:unknown,params:UsageParams,now=Date.now()):UsageReportV2 {
 const range=usageRange(params.since,params.until);
 if(!range||!raw||typeof raw!=='object')throw Error('invalid_usage_report');
 const input=raw as Record<string,unknown>;
 if(!Array.isArray(input.rows)||input.rows.length>10000)throw Error('invalid_usage_report');
 const m=(input.meta&&typeof input.meta==='object'?input.meta:{}) as Record<string,unknown>;
 const stamp=(key:string)=>typeof m[key]==='string'&&Number.isFinite(Date.parse(m[key] as string))?m[key] as string:null;
 const sourceCoverage=(key:string)=>{const start=stamp(key),continuous=stamp('continuous_since');return start&&continuous?usageCoverageDay({enabled:m.enabled,continuous_since:new Date(Math.max(Date.parse(start),Date.parse(continuous))).toISOString()},now):null;};
 const today=new Date(now+3*3600_000).toISOString().slice(0,10);
 const result:UsageReportV2={current:[],previous:[],tiers:[],previousTiers:[],timeline:[],previousTimeline:[],total:null,previousTotal:null,
  meta:{enabled:m.enabled===true,started_at:stamp('started_at'),continuous_since:stamp('continuous_since'),last_received_at:stamp('last_received_at'),v2_started_at:stamp('v2_started_at'),
   coverage_since:usageCoverageDay(m,now),client_v2_coverage_since:sourceCoverage('client_v2_enabled_at'),server_v2_coverage_since:sourceCoverage('server_v2_enabled_at'),complete:m.complete===true,device_supported:!['phone','computer'].includes(params.device??''),sensitive_details:false,partial_today:params.until===today}};
 const number=(r:Record<string,unknown>,key:string)=>{const n=Number(r[key]);if(r[key]===null||r[key]===undefined||!Number.isFinite(n)||n<0||n>Number.MAX_SAFE_INTEGER)throw Error('invalid_usage_metric');return n;};
 for(const rawRow of input.rows){
  if(!rawRow||typeof rawRow!=='object')throw Error('invalid_usage_metric');
  const r=rawRow as Record<string,unknown>;
  const axis=String(r.axis),action=String(r.action),screen=String(r.screen),tier=String(r.tier),period=String(r.period);
  if(!['current','previous','tiers','previousTiers','timeline','previousTimeline','total','previousTotal'].includes(axis)
    ||(action!==''&&!own(USAGE_ACTIONS,action)&&!own(RESOURCE_USAGE_ACTIONS,action)&&!own(SERVER_USAGE_ACTIONS,action))
    ||(screen!==''&&!own(USAGE_SCREENS,screen))||!['','visitor','free','basic','premium','unknown'].includes(tier)
    ||(period!==''&&!/^\d{4}-\d{2}(?:-\d{2})?$/.test(period)))throw Error('invalid_usage_metric');
  const server=action.startsWith('server.');
  const row:UsageMetricV2={key:[axis,screen,action,tier,period].join('/'),action,screen,tier,period,source:server?'server':action?'client':'mixed',
   unit:action.endsWith('.seconds')?'seconds':'count',views:number(r,'views'),clicks:number(r,'clicks'),successes:number(r,'successes'),errors:number(r,'errors'),cancelled:number(r,'cancelled'),blocked:r.blocked===undefined?0:number(r,'blocked'),quantity:number(r,'quantity'),users:null};
  if(!server&&r.sketch_versions===1&&r.users&&typeof r.users==='object'&&!Array.isArray(r.users)&&Object.keys(r.users).length){
   row.users=Math.round(estimateUsers(r.users as Sketch));
  }
  if(server&&!result.meta.device_supported){row.successes=null;row.quantity=null;}
  if((axis==='timeline'||axis==='previousTimeline')&&period){
   const start=period.length===7?`${period}-01`:period;
   const end=params.granularity==='month'?new Date(Date.UTC(Number(start.slice(0,4)),Number(start.slice(5,7)),0)).toISOString().slice(0,10)
    :params.granularity==='week'?new Date(Date.parse(start)+6*86400_000).toISOString().slice(0,10):start;
   const since=axis==='timeline'?range.since:range.previousSince,until=axis==='timeline'?range.until:range.previousUntil;
   const coverage=server?result.meta.server_v2_coverage_since:result.meta.client_v2_coverage_since;
   row.partialPeriod=since>start||until<end||(axis==='timeline'&&result.meta.partial_today&&end>=today)||!!(coverage&&coverage>start);
  }
  if(axis==='total'||axis==='previousTotal')result[axis]=row;
  else result[axis as 'current'|'previous'|'tiers'|'previousTiers'|'timeline'|'previousTimeline'].push(row);
 }
 return result;
}
