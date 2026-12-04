import {useEffect,useRef,useState} from 'react';
import {Info} from 'lucide-react';
import {useTheme} from '../../context/ThemeContext';
import {referralNoticeText,type ReferralNotice} from '../../lib/referralNotices';
import type {ReferralApi} from './ReferralBonusChoice';
export function ReferralNotices({api}:{api:ReferralApi}){
 const {theme}=useTheme();const [rows,setRows]=useState<ReferralNotice[]>([]),[offset,setOffset]=useState(0),[revision,setRevision]=useState(0),[error,setError]=useState(false),[busy,setBusy]=useState<string|null>(null);
 const noticeColor=theme.name==='light'?'text-[#a12f3b]':'text-[#f4a3aa]';
 const noticeFrame=theme.name==='light'?'border-[#a12f3b]/30 border-l-[#a12f3b] bg-[#a12f3b]/[0.03]':'border-[#f4a3aa]/40 border-l-[#f4a3aa] bg-[#f4a3aa]/[0.04]';
 const life=useRef(new AbortController()),sending=useRef(false);
 useEffect(()=>{
  const abort=new AbortController();life.current=abort;let timer:ReturnType<typeof setTimeout>;
  const load=()=>{void api.notices(offset,abort.signal).then(result=>{if(!abort.signal.aborted){setRows(result);setError(false);}},()=>{if(!abort.signal.aborted)setError(true);}).finally(()=>{if(!abort.signal.aborted)timer=setTimeout(()=>{if(document.visibilityState==='visible')load();else timer=setTimeout(load,30000);},30000);});};
  load();return()=>{abort.abort();clearTimeout(timer);};
 },[api,offset,revision]);
 const close=async(id:string)=>{if(sending.current)return;sending.current=true;setBusy(id);try{await api.dismissNotice(id,life.current.signal);if(!life.current.signal.aborted){setRows(prev=>prev.filter(n=>n.id!==id));setOffset(0);setRevision(n=>n+1);}}catch{if(!life.current.signal.aborted)setError(true);}finally{sending.current=false;if(!life.current.signal.aborted)setBusy(null);}};
 return <div className="space-y-3">
  {rows.map(n=><section key={n.id} role="status" aria-label="Изменение бонусного баланса" className={`relative rounded-xl border border-l-[3px] p-4 pr-14 text-sm ${noticeFrame} ${noticeColor}`}>
   <h3 className="mb-2 flex items-center gap-2 font-medium"><Info size={16} aria-hidden="true" className="shrink-0"/>Бонусный баланс скорректирован</h3><p>{referralNoticeText(n)}</p>
   <button data-usage-id="ReferralNotices.button.1" aria-label="Закрыть уведомление" disabled={busy!==null} onClick={()=>void close(n.id)} className="absolute right-1 top-1 flex min-h-11 min-w-11 items-center justify-center rounded-full text-xl opacity-70 hover:opacity-100 disabled:opacity-30">{busy===n.id?'…':'×'}</button>
  </section>)}
  {error&&<p role="alert" className="text-sm">Не удалось обновить уведомления. <button data-usage-id="ReferralNotices.button.2" className="min-h-11 underline" onClick={()=>setRevision(n=>n+1)}>Повторить</button></p>}
  {(offset>0||rows.length===20)&&<div className="flex gap-4 text-sm"><button data-usage-id="ReferralNotices.button.3" disabled={offset===0||busy!==null} className="min-h-11 underline disabled:opacity-30" onClick={()=>setOffset(n=>Math.max(0,n-20))}>Новее</button><button data-usage-id="ReferralNotices.button.4" disabled={rows.length<20||offset>=10000||busy!==null} className="min-h-11 underline disabled:opacity-30" onClick={()=>setOffset(n=>n+20)}>Старее</button></div>}
 </div>;
}
