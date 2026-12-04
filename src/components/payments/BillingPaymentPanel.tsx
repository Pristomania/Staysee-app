import {useEffect,useRef,useState,type ReactNode} from 'react';
import {useTheme} from '../../context/ThemeContext';
import {BillingAttemptController,type BillingAttemptState,type BillingOrderApi,type BillingStorage} from '../../lib/billingAttempt';
import {createBillingPoller} from '../../lib/billingPolling';
import {billingCheckoutCanResume,transitionBillingCheckout} from '../../lib/billingTransition';
import type {BillingCart,BillingCheckout,BillingProduct,SubscriptionState} from '../../lib/billingClient';
import {billingProductAvailable} from '../../lib/billingClient';
import {paymentStatusCopy} from '../../lib/livePaymentStatus';
import {canCheckPayment} from '../../lib/paymentPresentation';
import {PLANS} from '../../lib/plans';
import {OFFER_META} from '../../content/legal/offer';
import {BillingPackCard} from './BillingPackCard';
import {SubscriptionCancelAction} from './SubscriptionCancelAction';
import {FISCAL_ACCESS_NOTICE,SubscriptionCheckoutCard,SubscriptionManageCard} from './SubscriptionApprovalCards';
import {ReferralCheckout,ReferralRenewalChoice,type ReferralApi} from './ReferralBonusChoice';
import {ReferralWallet} from './ReferralWallet';
import type {ReferralQuote} from '../../lib/referralTypes';

export type BillingPanelApi=BillingOrderApi&{
 subscription:(signal:AbortSignal)=>Promise<SubscriptionState|null>;
 cancel:(id:string,signal:AbortSignal)=>Promise<boolean>;
};
type Props={userId:string;api:BillingPanelApi;storage:BillingStorage;enabled:boolean;productId:BillingProduct|null;currentTier:'free'|'basic'|'premium'|null;onClose:()=>void;onCheckout:(cart:BillingCart,checkout:BillingCheckout,signal:AbortSignal)=>Promise<void>;onConversations:()=>void;onRefreshPlan:()=>Promise<void>;referralApi?:ReferralApi};
/** Changing the owner synchronously discards all prior screen state. */
export function BillingPaymentPanel(props:Props){return <Panel key={props.userId} {...props}/>;}
function Panel({userId,api,storage,enabled,productId,currentTier,onClose,onCheckout,onConversations,onRefreshPlan,referralApi}:Props){
 const {theme}=useTheme();
 const [controller,setController]=useState<BillingAttemptController|null>(null);
 const [state,setState]=useState<BillingAttemptState>({phase:'loading'});
 const [subscription,setSubscription]=useState<SubscriptionState|null>(null),[subState,setSubState]=useState<'loading'|'ready'|'error'>('loading');
 const [revision,setRevision]=useState(0),[cancelError,setCancelError]=useState(false),[pollExhausted,setPollExhausted]=useState(false);
 const [transitionError,setTransitionError]=useState(false),[transitionBusy,setTransitionBusy]=useState(false);
 const life=useRef(new AbortController()),cancelPending=useRef(false),refreshed=useRef<string|null>(null),pollBudget=useRef({used:0}),pollOrder=useRef<string|null>(null),transitionPending=useRef(false);
 const region=useRef<HTMLDivElement>(null);
 useEffect(()=>{const abort=new AbortController();life.current=abort;return()=>abort.abort();},[]);
 useEffect(()=>{const model=new BillingAttemptController(userId,api,storage,()=>crypto.randomUUID(),enabled);setController(model);setState(model.state);const off=model.subscribe(setState);void model.init();return()=>{off();model.dispose();};},[userId,api,storage,enabled]);
 useEffect(()=>{const abort=new AbortController();setSubState('loading');void api.subscription(abort.signal).then(value=>{if(!abort.signal.aborted){setSubscription(value);setSubState('ready');}},()=>{if(!abort.signal.aborted)setSubState('error');});return()=>abort.abort();},[api,revision]);
 useEffect(()=>{if(productId){region.current?.focus();region.current?.scrollIntoView({block:'start'});}},[productId]);
 useEffect(()=>{
  if(state.result?.order.status!=='applied'||refreshed.current===state.result.order.id)return;
  refreshed.current=state.result.order.id;setRevision(v=>v+1);void onRefreshPlan().catch(()=>{refreshed.current=null;});
 },[state.result,onRefreshPlan]);
 // Sequential, visibility-aware and bounded. Manual checking remains available after the budget.
 useEffect(()=>{
  if(!controller||!state.attempt?.orderId||state.result?.order.status==='applied'||state.result?.order.status==='paid_unfulfilled')return;
  if(pollOrder.current!==state.attempt.orderId){pollOrder.current=state.attempt.orderId;pollBudget.current.used=0;setPollExhausted(false);}
  const poller=createBillingPoller({check:()=>controller.check(),isVisible:()=>document.visibilityState==='visible',budget:pollBudget.current,onExhausted:()=>setPollExhausted(true),schedule:(fn,delay)=>setTimeout(fn,delay),cancel:timer=>clearTimeout(timer as ReturnType<typeof setTimeout>)});
  const visible=()=>poller.visibilityChanged();poller.start();document.addEventListener('visibilitychange',visible);
  return()=>{poller.dispose();document.removeEventListener('visibilitychange',visible);};
 },[controller,state.attempt?.orderId,state.result?.order.status]);
 const cancel=async(id:string)=>{
  if(cancelPending.current)return false;cancelPending.current=true;setCancelError(false);
  try{const ok=await api.cancel(id,life.current.signal);if(life.current.signal.aborted)return false;if(ok!==true)throw Error();setSubscription(s=>s?{...s,autoRenew:false,nextChargeAt:null,pendingSubscriptions:s.pendingSubscriptions.map(p=>({...p,autoRenew:false}))}:s);setRevision(v=>v+1);return true;}
  catch{if(!life.current.signal.aborted)setCancelError(true);return false;}finally{cancelPending.current=false;}
 };
 const handOff=async(cart:BillingCart,checkout:BillingCheckout)=>{
  if(transitionPending.current||life.current.signal.aborted)return 'cancelled';
  transitionPending.current=true;setTransitionBusy(true);setTransitionError(false);
  try{const result=await transitionBillingCheckout(cart,checkout,life.current.signal,onCheckout);if(!life.current.signal.aborted)setTransitionError(result==='failed');return result;}
  finally{transitionPending.current=false;if(!life.current.signal.aborted)setTransitionBusy(false);}
 };
 const pay=async(cart:BillingCart)=>{const checkout=await controller?.start(cart);if(!checkout)throw Error('not_confirmed');if(await handOff(cart,checkout)==='failed')throw Error('checkout_transition_failed');};
 const retry=async()=>{try{const checkout=await controller?.retry();if(checkout&&controller?.state.attempt)await handOff(controller.state.attempt.cart,checkout);}catch{if(!life.current.signal.aborted)setTransitionError(true);}};
 const button=`min-h-11 rounded-xl border px-4 py-3 text-sm ${theme.btnBg} ${theme.btnText} ${theme.btnBorder}`;
 const result=state.result?paymentStatusCopy(state.result):null;
 const eligible=productId!==null&&billingProductAvailable(productId,currentTier);
 const canResume=billingCheckoutCanResume(enabled,state);
 const purchase=(quote:ReferralQuote|null=null,ready=true,useBonuses=false,bonusControl?:ReactNode)=>{
  if(!productId)return null;
  const withQuote=(cart:BillingCart):BillingCart=>quote?{...cart,referral:{quote,useBonuses}}:cart;
  const checkout=(cart:BillingCart)=>{if(quote&&Date.parse(quote.expiresAt)<=Date.now())return Promise.reject(Error('quote_expired'));return pay(withQuote(cart));};
  return productId==='basic'||productId==='premium'?<SubscriptionCheckoutCard key={`${productId}:${state.error??''}`} planId={productId} paymentEnabled={enabled&&eligible&&ready} payableKopecks={quote?.payableKopecks} originalKopecks={quote?.grossKopecks} bonusControl={bonusControl} onConfirm={v=>checkout({productId:v.planId,addVoice:v.addVoice,offerHash:v.offerHash,fiscalText:v.fiscalText,recurringText:v.recurringText})}/>:<BillingPackCard key={`${productId}:${state.error??''}`} productId={productId} enabled={enabled&&eligible&&ready} payableKopecks={quote?.payableKopecks} originalKopecks={quote?.grossKopecks} bonusControl={bonusControl} onConfirm={()=>checkout({productId,addVoice:false,offerHash:OFFER_META.sha256,recurringText:'',fiscalText:FISCAL_ACCESS_NOTICE})}/>;
 };
 return <div ref={region} tabIndex={-1} className={`space-y-5 outline-none ${theme.textPrimary}`}>
  {!state.attempt&&state.phase==='ready'&&state.error&&<p role="alert" className="text-sm">Заказ не создан: условия или доступность покупки изменились. Вернитесь к тарифам и примите актуальные условия заново.</p>}
  {state.phase==='loading'&&<p role="status">Загружаем состояние оплаты…</p>}
  {state.attempt||state.error==='storage'?<section className={`space-y-4 rounded-2xl border p-5 ${theme.surface} ${theme.border}`}>
   <h1 className="text-xl">{result?.title??'Проверка заказа'}</h1>
   <p role="status" className={`text-sm leading-relaxed ${theme.textSecondary}`}>{result?.body??'Результат перехода к оплате пока не подтверждён. Сохранили прежнюю попытку: новый заказ не создаётся.'}</p>
   {result?.dateLine&&<p>{result.dateLine}</p>}
   {!!result?.benefits.length&&<ul className="list-disc space-y-2 pl-5 text-sm">{result.benefits.map(text=><li key={text}>{text}</li>)}</ul>}
   {state.attempt?.orderId&&<p className="break-all text-xs">Номер заказа: {state.attempt.orderId}</p>}
   {state.error&&<p role="alert" className="text-sm">{state.error==='storage'?'Не удалось безопасно сохранить или прочитать заказ. Не оплачивайте повторно; обратитесь в поддержку.':'Не удалось подтвердить состояние. Если деньги списаны, повторно платить не нужно.'}</p>}
   {transitionError&&canResume&&<p role="alert" className="text-sm">Не удалось открыть страницу оплаты. Заказ сохранён. Можно повторить переход к тому же заказу; новый заказ не создаётся.</p>}
   {pollExhausted&&<p className="text-sm">Автоматическая проверка приостановлена. Можно проверить ещё раз вручную.</p>}
   <div className="flex flex-wrap gap-3">
    {state.attempt?.orderId&&canCheckPayment(state.result?.order.status)&&<button className={button} disabled={state.phase==='creating'||transitionBusy} onClick={()=>{void controller?.check();}}>Проверить оплату</button>}
    {canResume&&<button className={button} disabled={state.phase==='creating'||transitionBusy} onClick={()=>void retry()}>Продолжить прежнюю оплату</button>}
    {state.result?.order.status==='applied'&&<button className={button} onClick={()=>{controller?.finish();onClose();}}>Вернуться к тарифам</button>}
    <button className={button} onClick={onConversations}>К беседам</button>
   </div>
  </section>:state.phase==='ready'&&productId?<>
   <button className={button} onClick={onClose}>← Все тарифы</button>
   {currentTier==='basic'&&productId==='premium'&&<p className="text-sm leading-relaxed">Повышение тарифа: полная стоимость Premium, новые 30 дней с подтверждения оплаты. Остаток сообщений прежнего тарифа не переносится; докупленные пакеты сохраняются.</p>}
   {enabled&&!eligible&&<p role="status" className="text-sm">Покупка сейчас недоступна для текущего тарифа. Обновите состояние кабинета.</p>}
   {productId==='voice60'&&currentTier==='free'&&<p className="text-sm">Пакет голоса доступен на платных тарифах.</p>}
   {referralApi?<ReferralCheckout key={productId} api={referralApi} productId={productId}>{purchase}</ReferralCheckout>:purchase()}
  </>:null}
  {!productId&&<>
   {referralApi&&<ReferralWallet key={revision} api={referralApi}/>}
   {subState==='loading'&&<p role="status" className={`text-sm ${theme.textSecondary}`}>Загружаем подписку…</p>}
   {subState==='error'&&<div role="alert"><p className="text-sm">Не удалось подтвердить состояние подписки.</p><button className={button} onClick={()=>setRevision(v=>v+1)}>Обновить подписку</button></div>}
   {subState==='ready'&&subscription?.accessUntil&&subscription.status!=='failed'&&<SubscriptionManageCard subscription={{...subscription,accessUntil:subscription.accessUntil}} showNextPrice={!referralApi} renewalControl={referralApi&&subscription.status==='active'&&subscription.autoRenew?<ReferralRenewalChoice api={referralApi} subscriptionId={subscription.id} onChanged={()=>setRevision(v=>v+1)}/>:undefined} otherAutoRenew={subscription.pendingSubscriptions.some(p=>p.autoRenew)} onDisable={()=>cancel(subscription.id)}/>}
   {subState==='ready'&&subscription?.status==='failed'&&<p role="status" className="text-sm">Не удалось завершить оплату или продление этой подписки. Её автопродление отключено. Текущий доступ проверяйте в кабинете; если деньги списаны, обратитесь в поддержку с номером заказа.</p>}
   {subState==='ready'&&subscription&&subscription.status!=='failed'&&!subscription.accessUntil&&!subscription.autoRenew&&<p role="status" className="text-sm">Автопродление этой подписки отключено. Оплаченный доступ ещё не подтверждён.</p>}
   {subState==='ready'&&subscription?.pendingSubscriptions.some(p=>p.autoRenew)&&<section className={`space-y-3 rounded-xl border p-5 ${theme.border}`}><h2>Ожидает подтверждения оплаты</h2><p className="text-sm">Этот заказ ещё не подтверждает оплаченный доступ. Можно заранее отключить автопродление текущей и ожидающих подписок; это не отменяет сам платёж.</p><SubscriptionCancelAction paidUntil={subscription.accessUntil} planLabel={PLANS[subscription.planId].label} otherAutoRenew onDisable={()=>cancel(subscription.id)}/></section>}
   {cancelError&&<p role="alert" className="text-sm">Отключение не подтверждено сервером. Обновите состояние или попробуйте ещё раз.</p>}
  </>}
 </div>;
}
