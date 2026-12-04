import React,{useEffect,useRef,useState}from'react';
import{Mail}from'lucide-react';
import{CabinetRow}from'../CabinetRow';
import{useTheme}from'../../context/ThemeContext';
import{browserEmailMarketingApi}from'../../lib/emailMarketingBrowser';
import type{EmailMarketingState}from'../../lib/emailMarketing';
import{MarketingConsentControl}from'./MarketingConsentControl';
export function EmailMarketingPreferences({userId,cardClass}:{userId:string;cardClass:string}){return <Preferences key={userId} userId={userId} cardClass={cardClass}/>;}
function Preferences({userId,cardClass}:{userId:string;cardClass:string}){
 const{theme}=useTheme(),api=React.useMemo(()=>browserEmailMarketingApi(userId),[userId]);
 const[state,setState]=useState<EmailMarketingState|null>(null),[error,setError]=useState(false),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[revision,setRevision]=useState(0),[open,setOpen]=useState(false);
 const life=useRef(new AbortController()),pending=useRef(false),readRequest=useRef<AbortController|null>(null);
 useEffect(()=>{const abort=new AbortController();life.current=abort;return()=>abort.abort();},[]);
 useEffect(()=>{const abort=new AbortController();readRequest.current=abort;setError(false);void api.get(abort.signal).then(value=>{if(!abort.signal.aborted)setState(value);},()=>{if(!abort.signal.aborted)setError(true);});return()=>{abort.abort();if(readRequest.current===abort)readRequest.current=null;};},[api,revision]);
 const change=async(enabled:boolean)=>{
  if(pending.current||!state||life.current.signal.aborted)return;readRequest.current?.abort();pending.current=true;setBusy(true);setError(false);setNotice('');
  try{const value=await api.set(enabled,life.current.signal);if(!life.current.signal.aborted){setState(value);setNotice(value.enabled?'Рассылка включена.':'Рассылка отключена.');}}
  catch{if(!life.current.signal.aborted)setError(true);}finally{pending.current=false;if(!life.current.signal.aborted)setBusy(false);}
 };
 return <div><CabinetRow icon={Mail} title="Новостные и рекламные рассылки" theme={theme} cardClass={cardClass} trailing="expand" expanded={open} onClick={()=>setOpen(value=>!value)}/>{open&&<div className={`${cardClass} mt-1.5 space-y-3 px-4 py-4`}>
  {!state&&!error&&<p role="status" className={`text-xs ${theme.textMuted}`}>Загружаем настройки…</p>}
  <MarketingConsentControl checked={state?.enabled??false} disabled={!state||busy} onChange={value=>void change(value)}/>
  <p className={`text-[11px] leading-relaxed ${theme.textMuted}`}>Служебные письма об аккаунте, безопасности и оплате приходят независимо от этого выбора.</p>
  {busy&&<p role="status" className={`text-xs ${theme.textMuted}`}>Сохраняем…</p>}{notice&&<p role="status" className={`text-xs ${theme.textSecondary}`}>{notice}</p>}
  {error&&<div role="alert" className={`space-y-2 text-xs ${theme.textMuted}`}><p>Не удалось подтвердить настройку. Изменение не считаем сохранённым.</p><button data-usage-id="EmailMarketingPreferences.button.1" type="button" className="underline underline-offset-2" disabled={busy} onClick={()=>setRevision(n=>n+1)}>Проверить ещё раз</button></div>}
 </div>}</div>;
}
