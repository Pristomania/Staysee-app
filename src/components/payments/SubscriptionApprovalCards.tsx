import * as React from 'react';
import {Gift} from 'lucide-react';
import {useTheme} from '../../context/ThemeContext';
import {PLANS} from '../../lib/plans';
import {betaDiscount,subscriptionConsent} from '../../lib/planCopy';
import {OFFER_META} from '../../content/legal/offer';
import {PublicDocumentLink} from '../legal/PublicLegalLinks';
import {SubscriptionCancelAction} from './SubscriptionCancelAction';
import {subscriptionPresentation,type SubscriptionPresentationInput} from '../../lib/subscriptionPresentation';
import {billingProductAvailable} from '../../lib/billingClient';
type PlanId='basic'|'premium';
export type SubscriptionAcceptance=Readonly<{planId:PlanId;addVoice:false;offerVersion:string;offerHash:string;recurringText:string;fiscalText:string}>;
export type ManagedSubscription=Readonly<SubscriptionPresentationInput&{id:string;planId:PlanId;autoRenew:boolean;nextChargeAt:string|null;nextAmountRub:number;testRenewalMinutes?:0|10}>;
type TestPromoCheckout={recurringText:string;renewalMinutes:0|10;renewalPriceKopecks:number};
export const FISCAL_ACCESS_NOTICE='При получении успешной оплаты сумма учитывается как реализация, и на оплату оформляется один чек «Полный расчёт». Нажимая «Перейти к оплате», вы соглашаетесь с этим порядком. Он не ограничивает право на возврат и нашу обязанность обеспечивать оплаченный доступ.';
const rub=(value:number)=>value.toLocaleString('ru-RU',{minimumFractionDigits:Number.isInteger(value)?0:2,maximumFractionDigits:2})+' ₽';

/** UI only: caller must authenticate, independently price and persist the accepted terms on the server. */
export function SubscriptionCheckoutCard(props:{planId:PlanId;paymentEnabled?:boolean;onConfirm:(value:SubscriptionAcceptance)=>Promise<void>;payableKopecks?:number;originalKopecks?:number;bonusControl?:React.ReactNode;testPromo?:TestPromoCheckout}){
 return <Checkout key={`${props.planId}:${OFFER_META.sha256}`} {...props}/>;
}
function Checkout({planId,onConfirm,paymentEnabled=false,payableKopecks,originalKopecks,bonusControl,testPromo}:{planId:PlanId;paymentEnabled?:boolean;onConfirm:(value:SubscriptionAcceptance)=>Promise<void>;payableKopecks?:number;originalKopecks?:number;bonusControl?:React.ReactNode;testPromo?:TestPromoCheckout}){
 const {theme}=useTheme();
 const [accepted,setAccepted]=React.useState(false),[busy,setBusy]=React.useState(false),[error,setError]=React.useState(false);
 const pending=React.useRef(false),heading=React.useId();
 if(planId!=='basic'&&planId!=='premium')throw Error('invalid_subscription_plan');
 const plan=PLANS[planId],recurringText=testPromo?.recurringText??subscriptionConsent(plan),deal=testPromo?null:betaDiscount(plan),firstPrice=payableKopecks===undefined?plan.priceRub:payableKopecks/100;
 const originalPrice=originalKopecks!==undefined&&payableKopecks!==undefined&&originalKopecks>payableKopecks?rub(originalKopecks/100):deal?.oldPrice;
 const confirm=async()=>{
  if(!paymentEnabled||!accepted||pending.current)return;
  pending.current=true;setBusy(true);setError(false);
  try{await onConfirm({planId,addVoice:false,offerVersion:OFFER_META.version,offerHash:OFFER_META.sha256,recurringText,fiscalText:FISCAL_ACCESS_NOTICE});}
  catch{setError(true);}finally{pending.current=false;setBusy(false);}
 };
 return <section aria-labelledby={heading} className={`space-y-3 rounded-2xl border p-4 sm:p-5 ${theme.surface} ${theme.border} ${theme.textPrimary}`}>
  <header><p className={`text-sm ${theme.textSecondary}`}>Оформление подписки</p><h1 id={heading} className="mt-3" style={{fontFamily:"Georgia, 'Times New Roman', serif",fontSize:'clamp(1.75rem, 5vw, 2.25rem)',fontWeight:400,lineHeight:1.2,letterSpacing:'-0.025em'}}>{plan.label}</h1></header>
  {deal&&<p data-beta-discount className="inline-flex items-center gap-2 rounded-full bg-gradient-to-br from-[#e6cd95] to-[#c9a96e] px-3 py-1 text-xs font-semibold text-[#16120a]"><Gift aria-hidden="true" size={14} strokeWidth={1.6}/>{deal.badge}</p>}
  {bonusControl}
  <div className="space-y-3">
   <div className="flex flex-wrap items-baseline gap-4"><p data-current-price className="text-4xl font-medium tracking-tight">{rub(firstPrice)}</p>{originalPrice&&<s data-regular-price className={`relative inline-block text-lg ${theme.textPrimary}`} style={{opacity:0.8,textDecoration:'none'}}>{originalPrice}<svg aria-hidden="true" viewBox="0 0 100 24" preserveAspectRatio="none" style={{position:'absolute',inset:0,width:'100%',height:'100%',overflow:'visible',pointerEvents:'none'}}><path d="M 1 21 L 99 3" fill="none" stroke="#c9a96e" strokeWidth="2.2" strokeLinecap="round"/></svg></s>}</div>
   <p data-plan-volume className={`text-sm leading-relaxed ${theme.textSecondary}`}>{plan.periodDays} дней · {plan.messages} сообщений · {plan.voiceMinutes} минут голоса</p>
  </div>
  <dl className={`grid grid-cols-2 gap-3 rounded-xl p-3 ${theme.bg}`}><div><dt className={`text-xs ${theme.textSecondary}`}>Первый платёж</dt><dd data-first-payment className="mt-1 text-xl">{rub(firstPrice)}</dd></div><div><dt className={`text-xs ${theme.textSecondary}`}>{testPromo?(testPromo.renewalMinutes===10?'Одно тестовое списание':'Автопродление'):<>Далее, каждые {plan.periodDays} дней во время беты</>}</dt><dd data-recurring-payment className="mt-1 text-xl">{testPromo?(testPromo.renewalMinutes===10?rub(testPromo.renewalPriceKopecks/100):'Выключено'):rub(plan.priceRub)}</dd></div></dl>
  <p className={`text-sm leading-relaxed ${theme.textSecondary}`}>{testPromo?(testPromo.renewalMinutes===10?'Тестовое списание — не раньше чем через 10 минут после успешной оплаты. После единственной попытки автопродление отключится.':'Тестовая покупка без автоматических продлений.'):'Дата и время следующего списания по Москве появятся в «Тарифах» после оплаты.'}</p>
  <p className={`text-sm leading-relaxed ${theme.textSecondary}`}>Вы можете в любой момент отменить подписку в личном кабинете. Оплаченный доступ сохранится до конца периода.</p>
  <label className="flex min-h-11 cursor-pointer items-start gap-3"><input data-usage-id="SubscriptionApprovalCards.input.1" data-recurring-consent type="checkbox" checked={accepted} disabled={busy} onChange={event=>setAccepted(event.target.checked)} className="mt-1 h-5 w-5 shrink-0 accent-[#c9a96e]"/><span className="min-w-0 text-sm leading-relaxed">{recurringText} <PublicDocumentLink document="terms" pinned className="underline underline-offset-4">Оферта, редакция {OFFER_META.version}</PublicDocumentLink></span></label>
  {error&&<p role="alert" className="text-sm leading-relaxed">Не удалось подтвердить переход к оплате. Проверьте состояние прежнего заказа, прежде чем оплачивать снова.</p>}
  {!paymentEnabled&&<p role="status" className={`text-sm ${theme.textSecondary}`}>Оплата пока не включена. Здесь можно ознакомиться с условиями, деньги не списываются.</p>}
  <button data-usage-id="SubscriptionApprovalCards.button.2" type="button" disabled={!paymentEnabled||!accepted||busy} aria-busy={busy} onClick={()=>void confirm()} className="min-h-11 w-full rounded-xl bg-[#c9a96e] px-4 py-3 font-medium text-[#16120a] disabled:cursor-not-allowed disabled:opacity-40">{busy?'Подготавливаем оплату…':paymentEnabled?'Перейти к оплате':'Оплата пока не включена'}</button>
 </section>;
}

/** onDisable must resolve true only after authoritative server confirmation. Never cancels anything itself. */
export function SubscriptionManageCard(props:{subscription:ManagedSubscription;currentTier?:'free'|'basic'|'premium'|null;purchasedAccessUntil?:string|null;otherAutoRenew?:boolean;onDisable:()=>Promise<boolean>;onRenew?:(plan:PlanId)=>void;showNextPrice?:boolean;renewalControl?:React.ReactNode}){
 return <Manage key={`${props.subscription.id}:${props.subscription.planId}`} {...props}/>;
}
export function subscriptionRenewalCopy(off:boolean,otherAutoRenew:boolean,currentAccess=true){
 return {status:off?(otherAutoRenew?'Автопродление этого тарифа отключено':'Автопродление отключено'):'Автопродление включено',body:off?(otherAutoRenew?'У этого тарифа автосписания отключены, но есть ожидающая подписка с включённым автопродлением. Её можно отключить ниже.':`Следующих автоматических списаний не будет.${currentAccess?' Оплаченный тариф действует до указанного срока.':''}`):`Отключение остановит следующие автоматические списания и использование привязанной карты для них.${currentAccess?' Оплаченный тариф сохранится до конца срока.':''}`};
}
function Manage({subscription:s,onDisable,onRenew,currentTier=null,purchasedAccessUntil=null,otherAutoRenew=false,showNextPrice=true,renewalControl}:{subscription:ManagedSubscription;currentTier?:'free'|'basic'|'premium'|null;purchasedAccessUntil?:string|null;otherAutoRenew?:boolean;onDisable:()=>Promise<boolean>;onRenew?:(plan:PlanId)=>void;showNextPrice?:boolean;renewalControl?:React.ReactNode}){
 const {theme}=useTheme();
 const [cancelled,setCancelled]=React.useState(false);
 const heading=React.useId();
 const validDate=(value:string|null)=>value!==null&&Number.isFinite(Date.parse(value));
 const valid=s.id.length>0&&(s.planId==='basic'||s.planId==='premium')&&(s.accessUntil===null||validDate(s.accessUntil))&&(!s.autoRenew||s.status==='pending'||validDate(s.nextChargeAt))&&(s.testRenewalMinutes!==undefined?[0,10].includes(s.testRenewalMinutes)&&s.nextAmountRub===Math.round(s.nextAmountRub*100)/100:Number.isSafeInteger(s.nextAmountRub))&&s.nextAmountRub>0;
 if(!valid)return <p role="alert" className={`${theme.textPrimary} text-sm`}>Не удалось подтвердить состояние подписки. Обновите данные в «Тарифах».</p>;
 const date=(value:string)=>new Date(value).toLocaleString('ru-RU',{timeZone:'Europe/Moscow',day:'numeric',month:'long',year:'numeric',hour:'2-digit',minute:'2-digit'})+' МСК';
 const off=!s.autoRenew||cancelled;
 const presentation=subscriptionPresentation(s,currentTier,purchasedAccessUntil),currentAccess=presentation==='current';
 const renewalCopy=subscriptionRenewalCopy(off,otherAutoRenew,currentAccess);
 if(off&&(presentation==='ended'||presentation==='historical'))return <section data-previous-subscription aria-label="Предыдущий тариф" className={`flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-1 py-2 ${theme.textSecondary}`}>
  <div className="min-w-0 text-sm leading-relaxed"><p className="whitespace-nowrap">Предыдущий тариф:</p><p className={`whitespace-nowrap ${theme.textPrimary}`}>{PLANS[s.planId].label}</p></div>
  {onRenew&&!otherAutoRenew&&billingProductAvailable(s.planId,currentTier)&&<button data-usage-id="SubscriptionApprovalCards.button.3" type="button" onClick={()=>onRenew(s.planId)} className={`min-h-11 shrink-0 px-3 text-sm underline decoration-[#c9a96e]/40 underline-offset-4 ${theme.btnText}`}>Продлить</button>}
 </section>;
 return <section aria-labelledby={heading} className={`space-y-5 rounded-2xl border p-5 sm:p-7 ${theme.surface} ${theme.border} ${theme.textPrimary}`}>
  <header><p className={`text-sm ${theme.textSecondary}`}>{presentation==='historical'||presentation==='ended'?'Предыдущая подписка':'Управление подпиской'}</p><h1 id={heading} className="mt-2 text-2xl">{PLANS[s.planId].label}</h1></header>
  {currentAccess?<p>Доступ оплачен до <strong className="font-medium">{date(s.accessUntil!)}</strong>.</p>:<p role="status" className={`text-sm leading-relaxed ${theme.textSecondary}`}>{presentation==='pending'?'Ожидает подтверждения оплаты. Этот заказ ещё не подтверждает оплаченный доступ.':presentation==='failed'?'Не удалось завершить оплату или продление этой подписки. Если деньги списаны, обратитесь в поддержку с номером заказа.':presentation==='unknown'?'Текущий доступ ещё не подтверждён. Обновите состояние тарифа.':presentation==='unconfirmed'?'Оплата этой подписки не подтверждена.':presentation==='ended'?'Платный доступ по этой подписке завершён. Текущий тариф указан выше.':'Эта запись не подтверждает текущий платный доступ. Текущий тариф указан выше.'}</p>}
  {!currentAccess&&s.accessUntil&&presentation!=='unknown'&&<p className={`text-sm ${theme.textSecondary}`}>Срок в записи подписки: {date(s.accessUntil)}.</p>}
  {!off&&currentAccess&&<p data-next-charge className={`text-sm leading-relaxed ${theme.textSecondary}`}>Следующее списание: {date(s.nextChargeAt!)}{showNextPrice||s.testRenewalMinutes!==undefined?` · ${rub(s.nextAmountRub)}`:''}. {s.testRenewalMinutes!==undefined?'После единственной попытки тестовое автопродление отключится.':'Затем — каждые 30 дней, пока подписка включена.'}</p>}
  {!off&&currentAccess&&renewalControl}
  {!off&&!currentAccess&&<p className={`text-sm leading-relaxed ${theme.textSecondary}`}>Автопродление не отключено. Если ожидаете подтверждения оплаты или продления, обновите состояние подписки. Не оплачивайте повторно, если деньги уже списаны.</p>}
  {off&&<p className={`text-sm leading-relaxed ${theme.textSecondary}`}>{renewalCopy.body}</p>}
  <div className="space-y-1">
   <p role="status" className={`text-sm ${theme.textSecondary}`}>{renewalCopy.status}</p>
   <SubscriptionCancelAction allowCancellation={!off} paidUntil={currentAccess?s.accessUntil:null} planLabel={PLANS[s.planId].label} otherAutoRenew={otherAutoRenew} onDisable={async()=>{if(off)return false;const ok=await onDisable();if(ok===true)setCancelled(true);return ok;}}/>
  </div>
 </section>;
}
