import {useEffect,useRef,useState,type ReactNode} from 'react';
import {useTheme} from '../../context/ThemeContext';
import type {createReferralApi,ReferralRenewal} from '../../lib/referralClient';
import type {ReferralQuote,ReferralWallet} from '../../lib/referralTypes';
import type {BillingProduct} from '../../lib/billingClient';
import {bonusSelection,referralMoney as money} from '../../lib/referralViewModel';
import {PublicDocumentLink} from '../legal/PublicLegalLinks';
export type ReferralApi=ReturnType<typeof createReferralApi>;
export function ReferralCheckout({api,productId,children}:{api:ReferralApi;productId:BillingProduct;children:(quote:ReferralQuote|null,ready:boolean,useBonuses:boolean)=>ReactNode}){
 const {theme}=useTheme();const [useBonuses,setUseBonuses]=useState(false),[wallet,setWallet]=useState<ReferralWallet|null>(null),[quote,setQuote]=useState<ReferralQuote|null>(null),[ready,setReady]=useState(false),[error,setError]=useState(false),[revision,setRevision]=useState(0);
 useEffect(()=>{const abort=new AbortController();setReady(false);setError(false);setQuote(null);
  void (async()=>{const w=await api.wallet(abort.signal);if(abort.signal.aborted)return;setWallet(w);if(!w.enabled){setReady(true);return;}const q=await api.quote({productId,addVoice:false},useBonuses,abort.signal);if(!abort.signal.aborted){setQuote(q);setReady(true);}})().catch(()=>{if(!abort.signal.aborted)setError(true);});return()=>abort.abort();
 },[api,productId,useBonuses,revision]);
 return <div className="space-y-4">
  <section className={`space-y-3 rounded-xl border p-4 text-sm ${theme.border} ${theme.surface} ${theme.textSecondary}`}>
   {!ready&&!error&&<p role="status">Проверяем бонусы и стоимость…</p>}
   {error&&<div role="alert"><p>Не удалось рассчитать скидку. Оплата пока недоступна, чтобы не списать лишнее.</p><button className="min-h-11 underline" onClick={()=>setRevision(v=>v+1)}>Обновить расчёт</button></div>}
   {wallet?.enabled&&<>
    <PublicDocumentLink document="referralRules" pinned className="inline-block min-h-11 py-3 underline underline-offset-4"/>
    <p>Ваш баланс: {money(wallet.availableKopecks)} баллов · 1 балл = 1 ₽ скидки.</p>
    {wallet.welcomeEligible?<p>По приглашению — скидка 5% на первую покупку.</p>:<label className="flex min-h-11 items-center gap-3"><input type="checkbox" className="h-5 w-5 accent-[#c9a96e]" checked={useBonuses} disabled={!ready} onChange={e=>{setReady(false);setQuote(null);setUseBonuses(e.target.checked);}}/>Применить баллы — до 30% стоимости</label>}
    {quote&&(quote.welcomeDiscountKopecks>0||quote.bonusDiscountKopecks>0)&&<p>Скидка: {money(quote.welcomeDiscountKopecks+quote.bonusDiscountKopecks)} ₽. К оплате: <strong>{money(quote.payableKopecks)} ₽.</strong></p>}
    {quote&&<button className="min-h-11 underline" onClick={()=>{setReady(false);setRevision(v=>v+1);}}>Обновить расчёт</button>}
   </>}
  </section>
  {children(quote,ready,useBonuses)}
 </div>;
}
export function ReferralRenewalChoice({api,subscriptionId,onChanged}:{api:ReferralApi;subscriptionId:string;onChanged:()=>void}){
 const {theme}=useTheme();const [state,setState]=useState<ReferralRenewal|null>(null),[wallet,setWallet]=useState<ReferralWallet|null>(null),[error,setError]=useState(false),[busy,setBusy]=useState(false),[revision,setRevision]=useState(0);const sending=useRef(false),life=useRef(new AbortController());
 useEffect(()=>{const abort=new AbortController();life.current=abort;setError(false);setState(null);void Promise.all([api.renewal(subscriptionId,abort.signal),api.wallet(abort.signal)]).then(([s,w])=>{if(!abort.signal.aborted){setState(s);setWallet(w);}},()=>{if(!abort.signal.aborted)setError(true);});return()=>abort.abort();},[api,subscriptionId,revision]);
 const choose=async(selected:boolean)=>{if(!state||!wallet||sending.current)return;sending.current=true;setBusy(true);setError(false);try{const expected=selected?bonusSelection(state.priceKopecks,wallet.availableKopecks).bonusKopecks:0;await api.reserveRenewal(subscriptionId,selected,expected,life.current.signal,state);if(!life.current.signal.aborted){setRevision(v=>v+1);onChanged();}}catch{if(!life.current.signal.aborted)setError(true);}finally{sending.current=false;if(!life.current.signal.aborted)setBusy(false);}};
 if(!state)return <p role={error?'alert':'status'} className={`text-sm ${theme.textSecondary}`}>{error?'Не удалось проверить баллы для следующего списания. Обновите тарифы.':'Проверяем бонусы продления…'}</p>;
 return <section className={`space-y-3 rounded-xl border p-4 text-sm ${theme.border} ${theme.textSecondary}`}>
  {state.requiresReconsent?<p role="status">Условия изменились. Автосписание приостановлено. {state.selected?'Снимите прежний резерв, затем подтвердите новый расчёт.':'Выберите баллы или отдельно подтвердите полную стоимость.'}</p>:<p>Следующее списание: <strong>{money(state.payableKopecks!)} ₽</strong>{state.selected?` · ${money(state.reservedKopecks)} баллов зарезервировано.`:'.'}</p>}
  {!state.selected&&wallet&&wallet.enabled&&<p>При выборе баллов с карты будет списано <strong>{money(bonusSelection(state.priceKopecks,wallet.availableKopecks).payableKopecks)} ₽</strong> вместо {money(state.priceKopecks)} ₽.</p>}
  {(wallet?.enabled||state.selected)&&<label className="flex min-h-11 items-center gap-3"><input type="checkbox" className="h-5 w-5 accent-[#c9a96e]" checked={state.selected} disabled={busy||!state.selected&&(!wallet?.enabled||!wallet||bonusSelection(state.priceKopecks,wallet.availableKopecks).bonusKopecks===0)} onChange={e=>void choose(e.target.checked)}/>{state.requiresReconsent&&state.selected?'Снять прежний резерв':'Использовать баллы при ближайшем продлении'}</label>}
  {state.requiresReconsent&&!state.selected&&<button className="min-h-11 underline disabled:opacity-40" disabled={busy} onClick={()=>void choose(false)}>Подтвердить списание {money(state.priceKopecks)} ₽ без баллов</button>}
  <p>До 30% стоимости. Резерв нельзя потратить на другую покупку; галочку можно снять. Выбор действует только на одно продление.</p>
  <PublicDocumentLink document="referralRules" pinned className="inline-block min-h-11 py-3 underline underline-offset-4"/>
  {error&&<p role="alert">Изменение не подтверждено. Обновите данные перед повтором.</p>}
 </section>;
}
