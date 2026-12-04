import * as React from 'react';
import {Gift} from 'lucide-react';
import {useTheme} from '../../context/ThemeContext';
import {PLANS} from '../../lib/plans';
import {betaDiscount,subscriptionConsent} from '../../lib/planCopy';
import {OFFER_META} from '../../content/legal/offer';
import {PublicDocumentLink} from '../legal/PublicLegalLinks';
type PlanId='basic'|'premium';
export type SubscriptionAcceptance=Readonly<{planId:PlanId;addVoice:false;offerVersion:string;offerHash:string;recurringText:string;fiscalText:string}>;
export type ManagedSubscription=Readonly<{id:string;planId:PlanId;autoRenew:boolean;accessUntil:string;nextChargeAt:string|null;nextAmountRub:number}>;
export const FISCAL_ACCESS_NOTICE='При получении успешной оплаты сумма учитывается как реализация, и на оплату оформляется один чек «Полный расчёт». Нажимая «Перейти к оплате», вы соглашаетесь с этим порядком. Он не ограничивает право на возврат и нашу обязанность обеспечивать оплаченный доступ.';
const rub=(value:number)=>value.toLocaleString('ru-RU')+' ₽';

/** UI only: caller must authenticate, independently price and persist the accepted terms on the server. */
export function SubscriptionCheckoutCard(props:{planId:PlanId;paymentEnabled?:boolean;onConfirm:(value:SubscriptionAcceptance)=>Promise<void>}){
 return <Checkout key={`${props.planId}:${OFFER_META.sha256}`} {...props}/>;
}
function Checkout({planId,onConfirm,paymentEnabled=false}:{planId:PlanId;paymentEnabled?:boolean;onConfirm:(value:SubscriptionAcceptance)=>Promise<void>}){
 const {theme}=useTheme();
 const [accepted,setAccepted]=React.useState(false),[busy,setBusy]=React.useState(false),[error,setError]=React.useState(false);
 const pending=React.useRef(false),heading=React.useId();
 if(planId!=='basic'&&planId!=='premium')throw Error('invalid_subscription_plan');
 const plan=PLANS[planId],recurringText=subscriptionConsent(plan),deal=betaDiscount(plan);
 const confirm=async()=>{
  if(!paymentEnabled||!accepted||pending.current)return;
  pending.current=true;setBusy(true);setError(false);
  try{await onConfirm({planId,addVoice:false,offerVersion:OFFER_META.version,offerHash:OFFER_META.sha256,recurringText,fiscalText:FISCAL_ACCESS_NOTICE});}
  catch{setError(true);}finally{pending.current=false;setBusy(false);}
 };
 return <section aria-labelledby={heading} className={`space-y-5 rounded-2xl border p-5 sm:p-7 ${theme.surface} ${theme.border} ${theme.textPrimary}`}>
  <header><p className={`text-sm ${theme.textSecondary}`}>Оформление подписки</p><h1 id={heading} className="mt-3" style={{fontFamily:"Georgia, 'Times New Roman', serif",fontSize:'clamp(1.75rem, 5vw, 2.25rem)',fontWeight:400,lineHeight:1.2,letterSpacing:'-0.025em'}}>{plan.label}</h1></header>
  {deal&&<p data-beta-discount className="inline-flex items-center gap-2 rounded-full bg-gradient-to-br from-[#e6cd95] to-[#c9a96e] px-3 py-1 text-xs font-semibold text-[#16120a]"><Gift aria-hidden="true" size={14} strokeWidth={1.6}/>{deal.badge}</p>}
  <div className="space-y-3">
   <div className="flex flex-wrap items-baseline gap-4"><p data-current-price className="text-4xl font-medium tracking-tight">{rub(plan.priceRub)}</p>{deal&&<s data-regular-price className={`relative inline-block text-lg ${theme.textPrimary}`} style={{opacity:0.8,textDecoration:'none'}}>{deal.oldPrice}<svg aria-hidden="true" viewBox="0 0 100 24" preserveAspectRatio="none" style={{position:'absolute',inset:0,width:'100%',height:'100%',overflow:'visible',pointerEvents:'none'}}><path d="M 1 21 L 99 3" fill="none" stroke="#c9a96e" strokeWidth="2.2" strokeLinecap="round"/></svg></s>}</div>
   <p data-plan-volume className={`text-sm leading-relaxed ${theme.textSecondary}`}>{plan.periodDays} дней · {plan.messages} сообщений · {plan.voiceMinutes} минут голоса</p>
  </div>
  <dl className={`space-y-3 rounded-xl p-4 ${theme.bg}`}><div><dt className={`text-sm ${theme.textSecondary}`}>Первый платёж</dt><dd data-first-payment className="mt-1 text-2xl">{rub(plan.priceRub)}</dd></div><div><dt className={`text-sm ${theme.textSecondary}`}>Далее, каждые {plan.periodDays} дней во время беты</dt><dd data-recurring-payment className="mt-1 text-lg">{rub(plan.priceRub)}</dd></div></dl>
  <p className={`text-sm leading-relaxed ${theme.textSecondary}`}>Дата и время следующего списания по Москве появятся в «Тарифах» после оплаты.</p>
  <p className={`text-sm leading-relaxed ${theme.textSecondary}`}>Вы можете в любой момент отменить подписку в личном кабинете. Оплаченный доступ сохранится до конца периода.</p>
  <label className="flex min-h-11 cursor-pointer items-start gap-3"><input data-recurring-consent type="checkbox" checked={accepted} disabled={busy} onChange={event=>setAccepted(event.target.checked)} className="mt-1 h-5 w-5 shrink-0 accent-[#c9a96e]"/><span className="min-w-0 text-sm leading-relaxed">{recurringText} <PublicDocumentLink document="terms" pinned className="underline underline-offset-4">Оферта, редакция {OFFER_META.version}</PublicDocumentLink></span></label>
  {error&&<p role="alert" className="text-sm leading-relaxed">Не удалось подтвердить переход к оплате. Проверьте состояние прежнего заказа, прежде чем оплачивать снова.</p>}
  {!paymentEnabled&&<p role="status" className={`text-sm ${theme.textSecondary}`}>Оплата пока не включена. Здесь можно ознакомиться с условиями, деньги не списываются.</p>}
  <button type="button" disabled={!paymentEnabled||!accepted||busy} aria-busy={busy} onClick={()=>void confirm()} className="min-h-11 w-full rounded-xl bg-[#c9a96e] px-4 py-3 font-medium text-[#16120a] disabled:cursor-not-allowed disabled:opacity-40">{busy?'Подготавливаем оплату…':paymentEnabled?'Перейти к оплате':'Оплата пока не включена'}</button>
 </section>;
}

/** onDisable must resolve true only after authoritative server confirmation. Never cancels anything itself. */
export function SubscriptionManageCard(props:{subscription:ManagedSubscription;otherAutoRenew?:boolean;onDisable:()=>Promise<boolean>}){
 return <Manage key={`${props.subscription.id}:${props.subscription.planId}`} {...props}/>;
}
export function subscriptionRenewalCopy(off:boolean,otherAutoRenew:boolean){
 return {status:off?(otherAutoRenew?'Автопродление этого тарифа отключено':'Автопродление отключено'):'Автопродление включено',body:off?(otherAutoRenew?'У этого тарифа автосписания отключены, но есть ожидающая подписка с включённым автопродлением. Её можно отключить ниже.':'Следующих автоматических списаний не будет. Оплаченный тариф действует до указанного срока.'):'Отключение остановит следующие автоматические списания и использование привязанной карты для них. Оплаченный тариф сохранится до конца срока.'};
}
function Manage({subscription:s,onDisable,otherAutoRenew=false}:{subscription:ManagedSubscription;otherAutoRenew?:boolean;onDisable:()=>Promise<boolean>}){
 const {theme}=useTheme();
 const [cancelled,setCancelled]=React.useState(false),[busy,setBusy]=React.useState(false),[error,setError]=React.useState(false);
 const [confirming,setConfirming]=React.useState(false);
 const dialog=React.useRef<HTMLDialogElement>(null),keep=React.useRef<HTMLButtonElement>(null),trigger=React.useRef<HTMLButtonElement>(null);
 const pending=React.useRef(false),heading=React.useId();
 const confirmHeading=React.useId(),confirmBody=React.useId();
 React.useEffect(()=>{
  if(!confirming)return;
  const node=dialog.current,opener=trigger.current;if(!node)return;
  node.showModal();keep.current?.focus();
  return()=>{node.close();opener?.focus();};
 },[confirming]);
 const validDate=(value:string|null)=>value!==null&&Number.isFinite(Date.parse(value));
 const valid=s.id.length>0&&(s.planId==='basic'||s.planId==='premium')&&validDate(s.accessUntil)&&(!s.autoRenew||validDate(s.nextChargeAt))&&Number.isSafeInteger(s.nextAmountRub)&&s.nextAmountRub>0;
 if(!valid)return <p role="alert" className={`${theme.textPrimary} text-sm`}>Не удалось подтвердить состояние подписки. Обновите данные в «Тарифах».</p>;
 const date=(value:string)=>new Date(value).toLocaleString('ru-RU',{timeZone:'Europe/Moscow',day:'numeric',month:'long',year:'numeric',hour:'2-digit',minute:'2-digit'})+' МСК';
 const off=!s.autoRenew||cancelled;
 const renewalCopy=subscriptionRenewalCopy(off,otherAutoRenew);
 const disable=async()=>{
  if(off||pending.current)return;
  pending.current=true;setBusy(true);setError(false);
  try{if(await onDisable()!==true)throw Error('not_confirmed');setCancelled(true);setConfirming(false);}catch{setError(true);}finally{pending.current=false;setBusy(false);}
 };
 return <section aria-labelledby={heading} className={`space-y-5 rounded-2xl border p-5 sm:p-7 ${theme.surface} ${theme.border} ${theme.textPrimary}`}>
  <header><p className={`text-sm ${theme.textSecondary}`}>Управление подпиской</p><h1 id={heading} className="mt-2 text-2xl">{PLANS[s.planId].label}</h1></header>
  <p role="status" className="text-lg">{renewalCopy.status}</p>
  <p>Доступ оплачен до <strong className="font-medium">{date(s.accessUntil)}</strong>.</p>
  {!off&&<p data-next-charge className={`text-sm leading-relaxed ${theme.textSecondary}`}>Следующее списание: {date(s.nextChargeAt!)} · {rub(s.nextAmountRub)}. Затем — каждые 30 дней, пока подписка включена.</p>}
  {off&&<p className={`text-sm leading-relaxed ${theme.textSecondary}`}>{renewalCopy.body}</p>}
  {!off&&<details className="text-sm"><summary className={`min-h-11 cursor-pointer py-3 ${theme.textSecondary}`}>Настройки подписки</summary><button ref={trigger} type="button" onClick={()=>{setError(false);setConfirming(true);}} className={`min-h-11 py-3 underline underline-offset-4 ${theme.textSecondary}`}>Отключить автопродление</button></details>}
  {confirming&&<dialog ref={dialog} aria-labelledby={confirmHeading} aria-describedby={confirmBody} onCancel={event=>{if(pending.current)event.preventDefault();else setConfirming(false);}} className={`m-auto max-h-[85dvh] w-[calc(100%-2rem)] max-w-md overflow-y-auto rounded-2xl border p-6 shadow-2xl backdrop:bg-black/60 ${theme.surface} ${theme.border} ${theme.textPrimary}`}>
   <h2 id={confirmHeading} className="text-xl font-normal">Отключить автопродление?</h2>
   <div id={confirmBody} className={`mt-4 space-y-3 text-sm leading-relaxed ${theme.textSecondary}`}>
    <p>Новых автоматических списаний не будет. Тариф «{PLANS[s.planId].label}» останется доступен до {date(s.accessUntil)}.</p>
    <p>Затем кабинет перейдёт в бесплатный режим. Беседы и купленные пакеты сохранятся; возможности тарифа станут недоступны до новой оплаты.</p>
    {otherAutoRenew&&<p>Автопродление ожидающих подписок тоже будет отключено.</p>}
   </div>
   {error&&<p role="alert" className="mt-4 text-sm">Не удалось подтвердить отключение. Автопродление пока не отключено. Попробуйте ещё раз.</p>}
   <div className="mt-6 flex flex-col gap-3">
    <button ref={keep} type="button" disabled={busy} onClick={()=>setConfirming(false)} className={`min-h-11 rounded-xl border px-4 py-3 ${theme.btnBg} ${theme.btnText} ${theme.btnBorder} disabled:opacity-50`}>Оставить автопродление</button>
    <button type="button" disabled={busy} aria-busy={busy} onClick={()=>void disable()} className={`min-h-11 rounded-xl px-4 py-3 text-sm ${theme.textSecondary} disabled:opacity-50`}>{busy?'Отключаем…':'Да, отключить автопродление'}</button>
   </div>
  </dialog>}
  <PublicDocumentLink document="terms" pinned className={`inline-block min-h-11 py-3 text-sm underline underline-offset-4 ${theme.textSecondary}`}>Условия подписки и возврата</PublicDocumentLink>
 </section>;
}
