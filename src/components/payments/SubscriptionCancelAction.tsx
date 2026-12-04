import {useEffect,useId,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {useTheme} from '../../context/ThemeContext';
import {PublicDocumentLink} from '../legal/PublicLegalLinks';

/** All cancellation paths share one deliberate confirmation; only the caller changes billing. */
export function SubscriptionCancelAction({onDisable,paidUntil,planLabel,otherAutoRenew=false,allowCancellation=true}:{onDisable:()=>Promise<boolean>;paidUntil?:string|null;planLabel?:string;otherAutoRenew?:boolean;allowCancellation?:boolean}){
 const {theme}=useTheme();
 const [confirming,setConfirming]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(false);
 const pending=useRef(false),dialog=useRef<HTMLDialogElement>(null),keep=useRef<HTMLButtonElement>(null),trigger=useRef<HTMLButtonElement>(null);
 const heading=useId(),body=useId();
 useEffect(()=>{
  if(!confirming)return;
  const node=dialog.current,opener=trigger.current;if(!node)return;
  node.showModal();keep.current?.focus();
  return()=>{node.close();opener?.focus();};
 },[confirming]);
 const disable=async()=>{
  if(!allowCancellation||pending.current)return;
  pending.current=true;setBusy(true);setError(false);
  try{if(await onDisable()!==true)throw Error('not_confirmed');setConfirming(false);}catch{setError(true);}finally{pending.current=false;setBusy(false);}
 };
 const until=paidUntil?new Date(paidUntil).toLocaleString('ru-RU',{timeZone:'Europe/Moscow',day:'numeric',month:'long',year:'numeric',hour:'2-digit',minute:'2-digit'})+' МСК':null;
 return <>
  <details className="text-sm">
   <summary data-usage-id="SubscriptionCancelAction.summary.1" className={`min-h-11 cursor-pointer py-3 ${theme.textSecondary}`}>Настройки подписки</summary>
   <div className="flex flex-col items-start">
    <PublicDocumentLink document="terms" pinned className={`inline-block min-h-11 py-3 text-sm underline underline-offset-4 ${theme.textSecondary}`}>Условия подписки и возврата</PublicDocumentLink>
    {allowCancellation&&<button data-usage-id="SubscriptionCancelAction.button.2" ref={trigger} type="button" onClick={()=>{setError(false);setConfirming(true);}} className={`min-h-11 py-3 underline underline-offset-4 ${theme.textSecondary}`}>Отключить автопродление</button>}
   </div>
  </details>
  {confirming&&createPortal(<dialog ref={dialog} aria-labelledby={heading} aria-describedby={body} onCancel={event=>{if(pending.current)event.preventDefault();else setConfirming(false);}} className={`m-auto max-h-[85dvh] w-[calc(100%-2rem)] max-w-md overflow-y-auto rounded-2xl border p-6 shadow-2xl backdrop:bg-black/60 ${theme.surface} ${theme.border} ${theme.textPrimary}`}>
   <h2 id={heading} className="text-xl font-normal">Отключить автопродление?</h2>
   <div id={body} className={`mt-4 space-y-3 text-sm leading-relaxed ${theme.textSecondary}`}>
    <p>Новых автоматических списаний не будет.{until?` Тариф «${planLabel}» останется доступен до ${until}.`:' Это не отменяет сам платёж: его результат будет проверен отдельно.'}</p>
    {until&&<p>Затем кабинет перейдёт в бесплатный режим. Беседы и купленные пакеты сохранятся; возможности тарифа станут недоступны до новой оплаты.</p>}
    {otherAutoRenew&&<p>Автопродление ожидающих подписок тоже будет отключено.</p>}
   </div>
   {error&&<p role="alert" className="mt-4 text-sm">Не удалось подтвердить отключение. Автопродление пока не отключено. Попробуйте ещё раз.</p>}
   <div className="mt-6 flex flex-col gap-3">
    <button data-usage-id="SubscriptionCancelAction.button.3" ref={keep} type="button" disabled={busy} onClick={()=>setConfirming(false)} className={`min-h-11 rounded-xl border px-4 py-3 ${theme.btnBg} ${theme.btnText} ${theme.btnBorder} disabled:opacity-50`}>Оставить автопродление</button>
    <button data-usage-id="SubscriptionCancelAction.button.4" type="button" disabled={busy} aria-busy={busy} onClick={()=>void disable()} className={`min-h-11 rounded-xl px-4 py-3 text-sm ${theme.textSecondary} disabled:opacity-50`}>{busy?'Отключаем…':'Да, отключить автопродление'}</button>
   </div>
  </dialog>,document.body)}
 </>;
}
