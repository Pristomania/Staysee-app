import {useMemo,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {AdminContext} from '../../src/admin/adminContext';
import {UsageDashboard} from '../../src/admin/sections/usage/UsageDashboard';
import {buildUsageReportV2} from '../../supabase/functions/_shared/productUsageReportV2';
import {moscowToday} from '../../src/lib/productUsage/viewModels';
import type {UsageParams} from '../../supabase/functions/_shared/productUsageReport';
import type {AdminCallResult} from '../../src/lib/admin/adminApi';
import '../../src/index.css';
const base={axis:'current',screen:'chat',action:'server.message.saved',tier:'',period:'',views:0,clicks:0,successes:12,errors:0,cancelled:0,quantity:0,sketch_versions:0,users:null};
export function Fixture(){
 const [mode,setMode]=useState('normal');
 const context=useMemo(()=>({labels:[],call:async<T,>(action:string,raw:Record<string,unknown>):Promise<AdminCallResult<T>>=>{
  if(action!=='product_usage_v2')throw Error('wrong action');
  if(mode==='error')return {ok:false,status:503,reason:'network'};
  const params=raw as unknown as UsageParams;
  const all=[base,{...base,action:'server.voice.dictation.seconds',successes:0,quantity:90},
   {...base,action:'server.voice.speech.seconds',successes:0,quantity:120},
   {...base,action:'chat.copy',clicks:8,successes:7,errors:1,sketch_versions:1,users:{'1':2,'2':3}},
   {...base,axis:'tiers',tier:'basic',successes:5},{...base,axis:'tiers',tier:'premium',successes:7},
   {...base,axis:'timeline',period:moscowToday()},
   {...base,axis:'total',action:'',screen:'',successes:12,sketch_versions:1,users:{'1':2,'2':3}}];
  const rows=mode==='empty'?[]:all.filter(r=>(!params.action||r.action===params.action||r.axis==='total')&&(!params.tier||!r.tier||r.tier===params.tier));
  return {ok:true,data:buildUsageReportV2({rows,meta:{enabled:mode!=='off',complete:true,started_at:'2026-01-01T00:00Z',continuous_since:'2026-01-01T00:00Z',last_received_at:new Date().toISOString(),v2_started_at:'2026-01-02T00:00Z'}},params) as T};
 }}),[mode]);
 return <main className="p-4 max-w-7xl mx-auto"><div className="flex gap-3 mb-4">{['normal','off','error','empty'].map(m=><button key={m} onClick={()=>setMode(m)}>{m}</button>)}</div><AdminContext.Provider value={context}><UsageDashboard/></AdminContext.Provider></main>;
}
createRoot(document.getElementById('root')!).render(<Fixture/>);
