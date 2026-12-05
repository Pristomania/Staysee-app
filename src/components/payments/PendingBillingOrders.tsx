import {useEffect,useRef,useState} from 'react';
import {useTheme} from '../../context/ThemeContext';
import type {BillingStorage} from '../../lib/billingAttempt';
import {BILLING_SUPPORT_EMAIL,billingSupportHref,clearRecoveryReference,readRecoveryReference,recoveryLinkOrder,type BillingRecoveryApi,type RecoveredCheckout,type RecoveryOrder} from '../../lib/billingRecovery';
import {paymentStatusCopy,type LivePaymentStatus} from '../../lib/livePaymentStatus';
import {PaymentCheckingNotice} from './PaymentCheckingNotice';
import {createBillingPoller} from '../../lib/billingPolling';
import {createCheckoutExpiryPoller,type CheckoutExpiryBudget} from '../../lib/checkoutExpiry';
export function PendingCheckoutCard({order,busy,enabled=true,onResume}:{order:RecoveryOrder;busy:boolean;enabled?:boolean;onResume:()=>void}){
 const {theme}=useTheme();
 const button=`min-h-11 min-w-0 w-full rounded-xl border px-2 py-2 text-[0.8125rem] leading-snug ${theme.btnBg} ${theme.btnText} ${theme.btnBorder}`;
 return <section className={`space-y-3 rounded-2xl border p-5 ${theme.surface} ${theme.border}`} aria-label="Незавершённая покупка">
  <p className={`text-sm ${theme.textSecondary}`}>Незавершённая покупка</p>
  <div className="flex flex-wrap items-baseline justify-between gap-2"><h2 className="text-base font-medium">{order.productName.replace(/^StaySee AI:\s*/,'')}</h2><span>{(order.amountKopecks/100).toLocaleString('ru-RU',{maximumFractionDigits:2})} ₽</span></div>
  {order.disposition==='resumable'?<p className={`text-sm ${theme.textSecondary}`}>Деньги списались, а доступа нет? Напишите в поддержку: <a data-usage-id="PendingBillingOrders.a.2" className="underline underline-offset-4" href={billingSupportHref(order.orderId)}>{BILLING_SUPPORT_EMAIL}</a>. Повторно платить не нужно.</p>:order.disposition==='paid_unfulfilled'?<p className={`text-sm ${theme.textSecondary}`}>Оплата получена, но покупку пока не удалось применить. <a data-usage-id="PendingBillingOrders.a.1" className="underline underline-offset-4" href={billingSupportHref(order.orderId)}>Напишите в поддержку</a>. Повторно платить не нужно.</p>:<PaymentCheckingNotice orderId={order.orderId}/>}
  {order.disposition==='resumable'&&<div className="grid grid-cols-1 gap-2">
   <button data-usage-id="PendingBillingOrders.button.2" className={button} disabled={busy||!enabled} onClick={onResume}>Продолжить оплату</button>
  </div>}
 </section>;
}
type Props={userId:string;api:BillingRecoveryApi;storage:BillingStorage;localOrderId?:string;revision?:string;enabled:boolean;currentTier:'free'|'basic'|'premium'|null;purchasedAccessUntil:string|null;
 onSubmit:(value:RecoveredCheckout,signal:AbortSignal)=>Promise<void>;onClosed:(id:string)=>void;onRefreshPlan:()=>Promise<void>;onConversations:()=>void};
export function PendingBillingOrders(props:Props){
 const {theme}=useTheme();const {api,userId,storage,localOrderId,revision}=props;
 const callbacks=useRef(props);callbacks.current=props;
 const [orders,setOrders]=useState<RecoveryOrder[]>([]),[loading,setLoading]=useState(true),[error,setError]=useState(false),[busy,setBusy]=useState(false),[reload,setReload]=useState(0);
 const [paid,setPaid]=useState<LivePaymentStatus|null>(null);
 const [linkedStatusId,setLinkedStatusId]=useState<string|null>(null);
 const [actionError,setActionError]=useState(false);
 const [refreshing,setRefreshing]=useState(false);
 const loadedForUser=useRef<string|null>(null),expiryBudget=useRef<CheckoutExpiryBudget>(new Map());
 const life=useRef(new AbortController()),working=useRef(false);
 const [reference,setReference]=useState(()=>readRecoveryReference(storage,userId));
 const pollBudget=useRef({used:0});
 const [linkOrder]=useState(()=>typeof window!=='undefined'?recoveryLinkOrder(window.location.search):null);
 useEffect(()=>{
  const abort=new AbortController();life.current=abort;setRefreshing(true);if(loadedForUser.current!==userId)setLoading(true);setError(false);
  void (async()=>{
   try{
    const values=await api.recoveries(abort.signal,localOrderId??linkOrder??reference?.orderId);
    if(abort.signal.aborted)return;
    for(const order of values)if(order.disposition==='closed'){
     callbacks.current.onClosed(order.orderId);
     if(reference?.orderId===order.orderId){clearRecoveryReference(storage,userId);setReference(null);}
    }
    setOrders(values.filter(o=>o.disposition!=='closed'));
    const linked=linkOrder?values.find(o=>o.orderId===linkOrder&&o.disposition!=='closed'):null;
    setLinkedStatusId(linked?.orderId??null);
    const target=reference?.orderId??linked?.orderId;
    if(target){
     const result=await api.status(target,abort.signal);if(abort.signal.aborted)return;
     if(result.order.status==='applied'||result.order.status==='paid_unfulfilled'){
      setPaid(result);await callbacks.current.onRefreshPlan();
     }
    }
   }catch{if(!abort.signal.aborted)setError(true);}
   finally{if(!abort.signal.aborted){loadedForUser.current=userId;setLoading(false);setRefreshing(false);}}
  })();
  return()=>abort.abort();
 },[api,userId,storage,localOrderId,linkOrder,reference,revision,reload]);
 useEffect(()=>{
  if(refreshing||busy)return;
  const poller=createCheckoutExpiryPoller({orders,budget:expiryBudget.current,now:Date.now,
   isVisible:()=>document.visibilityState==='visible',onRefresh:()=>setReload(v=>v+1),
   schedule:(fn,delay)=>setTimeout(fn,delay),cancel:timer=>clearTimeout(timer as ReturnType<typeof setTimeout>)});
  const visible=()=>poller.visibilityChanged();poller.start();document.addEventListener('visibilitychange',visible);
  return()=>{poller.dispose();document.removeEventListener('visibilitychange',visible);};
 },[orders,refreshing,busy]);
 useEffect(()=>{
  const target=reference?.orderId??linkedStatusId;
  if(!target||paid)return;
  const abort=new AbortController();
  const poller=createBillingPoller({budget:pollBudget.current,isVisible:()=>document.visibilityState==='visible',onExhausted:()=>{},
   schedule:(fn,delay)=>setTimeout(fn,delay),cancel:timer=>clearTimeout(timer as ReturnType<typeof setTimeout>),
   check:async()=>{
    const result=await api.status(target,abort.signal);if(abort.signal.aborted)return;
    if(result.order.status==='applied'||result.order.status==='paid_unfulfilled'){setPaid(result);await callbacks.current.onRefreshPlan();}
   }});
  const visible=()=>poller.visibilityChanged();poller.start();document.addEventListener('visibilitychange',visible);
  return()=>{abort.abort();poller.dispose();document.removeEventListener('visibilitychange',visible);};
 },[api,reference,linkedStatusId,paid]);
 const run=async(order:RecoveryOrder)=>{
  if(working.current||life.current.signal.aborted)return;
  working.current=true;setBusy(true);setError(false);setActionError(false);const signal=life.current.signal;
  try{
   if(!props.enabled)throw Error('payments_disabled');
   const result=await api.resumeCheckout(order.orderId,signal);if(signal.aborted)return;
   await callbacks.current.onSubmit(result,signal);
  }catch{if(!signal.aborted){setActionError(true);setReload(v=>v+1);}}
  finally{working.current=false;if(!signal.aborted)setBusy(false);}
 };
 const copy=paid?paymentStatusCopy(paid,{tier:props.currentTier,purchasedAccessUntil:props.purchasedAccessUntil}):null;
 const button=`min-h-11 rounded-xl border px-4 py-2 text-sm ${theme.btnBg} ${theme.btnText} ${theme.btnBorder}`;
 return <>
  {loading&&<p className={`text-sm ${theme.textSecondary}`} role="status">Проверяем покупки…</p>}
  {(error||actionError)&&<div className={`space-y-3 rounded-xl border p-4 ${theme.border}`}><PaymentCheckingNotice orderId={localOrderId??linkOrder??reference?.orderId}/><button data-usage-id="PendingBillingOrders.button.4" className={button} disabled={busy} onClick={()=>{setActionError(false);setReload(v=>v+1);}}>Проверить оплату</button></div>}
  {copy&&<section className={`space-y-3 rounded-2xl border p-5 ${theme.surface} ${theme.border}`}><h2 className="text-xl">{copy.title}</h2><p>{copy.body}</p>{copy.dateLine&&<p>{copy.dateLine}</p>}{!!copy.benefits.length&&<ul className="list-disc space-y-1 pl-5">{copy.benefits.map(text=><li key={text}>{text}</li>)}</ul>}
   <button data-usage-id="PendingBillingOrders.button.5" className={button} onClick={()=>{clearRecoveryReference(storage,userId);setPaid(null);props.onConversations();}}>К беседам</button>
  </section>}
  {orders.filter(o=>(o.disposition==='resumable'||o.disposition==='checking'||o.disposition==='paid_unfulfilled')&&o.orderId!==paid?.order.id).map(order=><PendingCheckoutCard key={order.orderId} order={order} busy={busy} enabled={props.enabled} onResume={()=>void run(order)}/>)}
 </>;
}
