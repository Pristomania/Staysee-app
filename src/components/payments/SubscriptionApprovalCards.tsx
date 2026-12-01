import * as React from 'react';
import {useTheme} from '../../context/ThemeContext';
import {PLANS,VOICE_PACK} from '../../lib/plans';
import {subscriptionConsent} from '../../lib/planCopy';
import {OFFER_META} from '../../content/legal/offer';
import {PublicDocumentLink} from '../legal/PublicLegalLinks';
type PlanId='basic'|'premium';
export type SubscriptionAcceptance=Readonly<{planId:PlanId;addVoice:boolean;offerVersion:string;offerHash:string;recurringText:string;fiscalText:string}>;
export type ManagedSubscription=Readonly<{id:string;planId:PlanId;autoRenew:boolean;accessUntil:string;nextChargeAt:string|null;nextAmountRub:number}>;
export const FISCAL_ACCESS_NOTICE='При получении успешной оплаты сумма учитывается как реализация, и на оплату оформляется один чек «Полный расчёт». Нажимая «Перейти к оплате», вы соглашаетесь с этим порядком. Он не ограничивает право на возврат и нашу обязанность обеспечивать оплаченный доступ.';
const rub=(value:number)=>value.toLocaleString('ru-RU')+' ₽';

/** UI only: caller must authenticate, independently price and persist the accepted terms on the server. */
export function SubscriptionCheckoutCard(props:{planId:PlanId;onConfirm:(value:SubscriptionAcceptance)=>Promise<void>}){
 return <Checkout key={`${props.planId}:${OFFER_META.sha256}`} {...props}/>;
}
function Checkout({planId,onConfirm}:{planId:PlanId;onConfirm:(value:SubscriptionAcceptance)=>Promise<void>}){
 const {theme}=useTheme();
 const [accepted,setAccepted]=React.useState(false),[addVoice,setAddVoice]=React.useState(false),[busy,setBusy]=React.useState(false),[error,setError]=React.useState(false);
 const pending=React.useRef(false),heading=React.useId();
 if(planId!=='basic'&&planId!=='premium')throw Error('invalid_subscription_plan');
 const plan=PLANS[planId],recurringText=subscriptionConsent(plan);
 const confirm=async()=>{
  if(!accepted||pending.current)return;
  pending.current=true;setBusy(true);setError(false);
  try{await onConfirm({planId,addVoice,offerVersion:OFFER_META.version,offerHash:OFFER_META.sha256,recurringText,fiscalText:FISCAL_ACCESS_NOTICE});}
  catch{setError(true);}finally{pending.current=false;setBusy(false);}
 };
 return <section aria-labelledby={heading} className={`space-y-5 rounded-2xl border p-5 sm:p-7 ${theme.surface} ${theme.border} ${theme.textPrimary}`}>
  <header><p className={`text-sm ${theme.textSecondary}`}>Оформление подписки</p><h1 id={heading} className="mt-2 text-2xl">{plan.label}</h1></header>
  <p>{rub(plan.priceRub)} за {plan.periodDays} дней · {plan.messages} сообщений.</p>
  <p className={`text-sm leading-relaxed ${theme.textSecondary}`}>Доступ откроется после подтверждения оплаты и действует весь оплаченный срок, даже если сообщения закончатся раньше.</p>
  <label className={`flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border p-3 ${theme.border}`}>
   <input type="checkbox" checked={addVoice} disabled={busy} onChange={event=>{setAddVoice(event.target.checked);setAccepted(false);}} className="mt-1 h-5 w-5 shrink-0 accent-[#c9a96e]"/>
   <span className="min-w-0 text-sm leading-relaxed">Добавить {VOICE_PACK.seconds/60} минут голоса — {rub(VOICE_PACK.priceRub)}.<span className={`mt-1 block ${theme.textSecondary}`}>Разово, только к первому платежу. Действуют {VOICE_PACK.validMonths} месяцев, расходуются после минут тарифа.</span></span>
  </label>
  <dl className={`space-y-3 rounded-xl p-4 ${theme.bg}`}><div><dt className={`text-sm ${theme.textSecondary}`}>Первый платёж</dt><dd data-first-payment className="mt-1 text-2xl">{rub(plan.priceRub+(addVoice?VOICE_PACK.priceRub:0))}</dd></div><div><dt className={`text-sm ${theme.textSecondary}`}>Далее, каждые {plan.periodDays} дней</dt><dd data-recurring-payment className="mt-1 text-lg">{rub(plan.priceRub)} — только тариф</dd></div></dl>
  <p className={`text-sm leading-relaxed ${theme.textSecondary}`}>Дата и время следующего списания по Москве появятся в «Тарифах» после оплаты. Изменение цены — с уведомлением не менее чем за 10 дней. Отключить автопродление можно там же в любой момент; оплаченный доступ сохранится до конца периода.</p>
  <label className="flex min-h-11 cursor-pointer items-start gap-3"><input data-recurring-consent type="checkbox" checked={accepted} disabled={busy} onChange={event=>setAccepted(event.target.checked)} className="mt-1 h-5 w-5 shrink-0 accent-[#c9a96e]"/><span className="min-w-0 text-sm leading-relaxed">{recurringText} <PublicDocumentLink document="terms" pinned className="underline underline-offset-4">Оферта, редакция {OFFER_META.version}</PublicDocumentLink></span></label>
  <p className={`text-sm leading-relaxed ${theme.textSecondary}`}>{FISCAL_ACCESS_NOTICE}</p>
  <p className={`text-sm leading-relaxed ${theme.textSecondary}`}>Возврат первой оплаты: в течение 3 дней, если использовано не больше 3 диалоговых пар. Иные законные основания возврата сохраняются.</p>
  {error&&<p role="alert" className="text-sm leading-relaxed">Не удалось подтвердить переход к оплате. Проверьте состояние прежнего заказа, прежде чем оплачивать снова.</p>}
  <button type="button" disabled={!accepted||busy} aria-busy={busy} onClick={()=>void confirm()} className="min-h-11 w-full rounded-xl bg-[#c9a96e] px-4 py-3 font-medium text-[#16120a] disabled:cursor-not-allowed disabled:opacity-40">{busy?'Подготавливаем оплату…':'Перейти к оплате'}</button>
 </section>;
}

/** onDisable must resolve true only after authoritative server confirmation. Never cancels anything itself. */
export function SubscriptionManageCard(props:{subscription:ManagedSubscription;onDisable:()=>Promise<boolean>}){
 return <Manage key={`${props.subscription.id}:${props.subscription.planId}`} {...props}/>;
}
function Manage({subscription:s,onDisable}:{subscription:ManagedSubscription;onDisable:()=>Promise<boolean>}){
 const {theme}=useTheme();
 const [cancelled,setCancelled]=React.useState(false),[busy,setBusy]=React.useState(false),[error,setError]=React.useState(false);
 const pending=React.useRef(false),heading=React.useId();
 const validDate=(value:string|null)=>value!==null&&Number.isFinite(Date.parse(value));
 const valid=s.id.length>0&&(s.planId==='basic'||s.planId==='premium')&&validDate(s.accessUntil)&&(!s.autoRenew||validDate(s.nextChargeAt))&&Number.isSafeInteger(s.nextAmountRub)&&s.nextAmountRub>0;
 if(!valid)return <p role="alert" className={`${theme.textPrimary} text-sm`}>Не удалось подтвердить состояние подписки. Обновите данные в «Тарифах».</p>;
 const date=(value:string)=>new Date(value).toLocaleString('ru-RU',{timeZone:'Europe/Moscow',day:'numeric',month:'long',year:'numeric',hour:'2-digit',minute:'2-digit'})+' МСК';
 const off=!s.autoRenew||cancelled;
 const disable=async()=>{
  if(off||pending.current)return;
  pending.current=true;setBusy(true);setError(false);
  try{if(await onDisable()!==true)throw Error('not_confirmed');setCancelled(true);}catch{setError(true);}finally{pending.current=false;setBusy(false);}
 };
 return <section aria-labelledby={heading} className={`space-y-5 rounded-2xl border p-5 sm:p-7 ${theme.surface} ${theme.border} ${theme.textPrimary}`}>
  <header><p className={`text-sm ${theme.textSecondary}`}>Управление подпиской</p><h1 id={heading} className="mt-2 text-2xl">{PLANS[s.planId].label}</h1></header>
  <p role="status" className="text-lg">{off?'Автопродление отключено':'Автопродление включено'}</p>
  <p>Доступ оплачен до <strong className="font-medium">{date(s.accessUntil)}</strong>.</p>
  {!off&&<p data-next-charge className={`text-sm leading-relaxed ${theme.textSecondary}`}>Следующее списание: {date(s.nextChargeAt!)} · {rub(s.nextAmountRub)}. Затем — каждые 30 дней, пока подписка включена.</p>}
  <p className={`text-sm leading-relaxed ${theme.textSecondary}`}>{off?'Следующих автоматических списаний не будет. Оплаченный тариф действует до указанного срока.':'Отключение остановит следующие автоматические списания и использование привязанной карты для них. Оплаченный тариф сохранится до конца срока.'}</p>
  <p className={`text-sm leading-relaxed ${theme.textSecondary}`}>Беседы и купленные пакеты не удаляются при отключении. После окончания тарифа действуют ограничения бесплатного режима.</p>
  {error&&<p role="alert" className="text-sm leading-relaxed">Не удалось подтвердить отключение. Подписка пока не отмечена как отключённая. Обновите её состояние или попробуйте ещё раз.</p>}
  {!off&&<button type="button" disabled={busy} aria-busy={busy} onClick={()=>void disable()} className={`min-h-11 w-full rounded-xl border px-4 py-3 ${theme.btnBg} ${theme.btnText} ${theme.btnBorder} disabled:opacity-50`}>{busy?'Отключаем…':'Отключить автопродление'}</button>}
  <PublicDocumentLink document="terms" pinned className={`inline-block min-h-11 py-3 text-sm underline underline-offset-4 ${theme.textSecondary}`}>Условия подписки и возврата</PublicDocumentLink>
 </section>;
}
