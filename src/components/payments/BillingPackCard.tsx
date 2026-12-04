import {useId,useRef,useState,type ReactNode} from 'react';
import {useTheme} from '../../context/ThemeContext';
import {PACK,VOICE_PACK} from '../../lib/plans';
import {packRows,voicePackRows} from '../../lib/planCopy';
import {OFFER_META} from '../../content/legal/offer';
import {PublicDocumentLink} from '../legal/PublicLegalLinks';
import {FISCAL_ACCESS_NOTICE} from './SubscriptionApprovalCards';
export function BillingPackCard({productId,enabled,onConfirm,payableKopecks,originalKopecks,bonusControl}:{productId:'pack100'|'voice60';enabled:boolean;onConfirm:()=>Promise<void>;payableKopecks?:number;originalKopecks?:number;bonusControl?:ReactNode}){
 const {theme}=useTheme(),heading=useId(),pending=useRef(false);
 const [accepted,setAccepted]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(false);
 const voice=productId==='voice60',price=payableKopecks!==undefined?payableKopecks/100:voice?VOICE_PACK.priceRub:PACK.priceRub;
 return <section aria-labelledby={heading} className={`space-y-3 rounded-2xl border p-4 sm:p-5 ${theme.surface} ${theme.border} ${theme.textPrimary}`}>
  <header><p className={`text-sm ${theme.textSecondary}`}>Разовая покупка</p><h1 id={heading} className="mt-2 text-2xl">{voice?`${VOICE_PACK.seconds/60} минут голоса`:`${PACK.messages} сообщений`}</h1></header>
  {bonusControl}
  <div className="flex flex-wrap items-baseline gap-4"><p data-current-price className="text-4xl font-medium tracking-tight">{price.toLocaleString('ru-RU')} ₽</p>{originalKopecks!==undefined&&payableKopecks!==undefined&&originalKopecks>payableKopecks&&<s data-regular-price className={`text-lg ${theme.textSecondary}`}>{(originalKopecks/100).toLocaleString('ru-RU')} ₽</s>}</div>
  <p className={`text-sm ${theme.textSecondary}`}>Без подписки и автосписаний. Покупка не меняет тариф и срок его действия, не открывает дополнительные функции.</p>
  <ul className={`list-disc space-y-2 pl-5 text-sm ${theme.textSecondary}`}>{(voice?voicePackRows():packRows()).map(text=><li key={text}>{text}</li>)}</ul>
  <label className="flex min-h-11 items-start gap-3 text-sm"><input data-usage-id="BillingPackCard.input.1" type="checkbox" checked={accepted} disabled={busy} onChange={e=>setAccepted(e.target.checked)} className="mt-1 h-5 w-5 shrink-0 accent-[#c9a96e]"/><span>Принимаю условия разовой покупки. <PublicDocumentLink document="terms" pinned className="underline underline-offset-4">Оферта, редакция {OFFER_META.version}</PublicDocumentLink></span></label>
  <p className={`text-sm leading-relaxed ${theme.textSecondary}`}>{FISCAL_ACCESS_NOTICE}</p>
  {!enabled&&<p role="status" className={`text-sm ${theme.textSecondary}`}>Оплата пока не включена. Деньги не списываются.</p>}
  {error&&<p role="alert" className="text-sm">Не удалось подготовить оплату. Проверьте прежний заказ, прежде чем создавать новый.</p>}
  <button data-usage-id="BillingPackCard.button.2" data-usage-variant={productId} type="button" disabled={!enabled||!accepted||busy} className="min-h-11 w-full rounded-xl bg-[#c9a96e] px-4 py-3 font-medium text-[#16120a] disabled:opacity-40" onClick={()=>{
   if(!enabled||!accepted||pending.current)return;pending.current=true;setBusy(true);setError(false);
   void onConfirm().catch(()=>setError(true)).finally(()=>{pending.current=false;setBusy(false);});
  }}>{busy?'Подготавливаем оплату…':enabled?'Перейти к оплате':'Оплата пока не включена'}</button>
 </section>;
}
