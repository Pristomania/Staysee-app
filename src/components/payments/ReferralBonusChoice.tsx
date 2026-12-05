import {useEffect,useRef,useState,type ReactNode} from 'react';
import {RefreshCw} from 'lucide-react';
import {useTheme} from '../../context/ThemeContext';
import type {createReferralApi,ReferralRenewal} from '../../lib/referralClient';
import type {ReferralQuote,ReferralWallet} from '../../lib/referralTypes';
import type {BillingProduct} from '../../lib/billingClient';
import {bonusSelection,referralMoney as money} from '../../lib/referralViewModel';
import {PublicDocumentLink} from '../legal/PublicLegalLinks';
import {PUBLIC_DOCUMENT_META} from '../../lib/publicSite';
import {conditionalRenewalReady} from '../../lib/referralNotices';
import {ReferralNotices} from './ReferralNotices';
export type ReferralApi=ReturnType<typeof createReferralApi>;
export function ReferralCheckout({api,productId,children}:{api:ReferralApi;productId:BillingProduct;children:(quote:ReferralQuote|null,ready:boolean,useBonuses:boolean,control:ReactNode)=>ReactNode}){
 const {theme}=useTheme();const [useBonuses,setUseBonuses]=useState(false),[wallet,setWallet]=useState<ReferralWallet|null>(null),[quote,setQuote]=useState<ReferralQuote|null>(null),[ready,setReady]=useState(false),[error,setError]=useState(false),[revision,setRevision]=useState(0);
 const [promoDraft,setPromoDraft]=useState(''),[promoCode,setPromoCode]=useState('');
 useEffect(()=>{const abort=new AbortController();setReady(false);setError(false);setQuote(null);
  void (async()=>{const w=await api.wallet(abort.signal);if(abort.signal.aborted)return;setWallet(w);if(promoCode&&(!w.enabled||!w.testPromoAvailable))throw Error('test_promo_unavailable');if(!w.enabled){setReady(true);return;}const q=await api.quote({productId,addVoice:false},useBonuses,abort.signal,promoCode||undefined);if(!abort.signal.aborted){setQuote(q);setReady(true);}})().catch(()=>{if(!abort.signal.aborted)setError(true);});return()=>abort.abort();
 },[api,productId,useBonuses,revision,promoCode]);
 const applyPromo=(code:string)=>{setReady(false);setQuote(null);setUseBonuses(false);setPromoCode(code);setRevision(v=>v+1);};
 const control=<div className={`space-y-1 text-sm ${theme.textSecondary}`}>
   {!ready&&!error&&<p role="status">Проверяем бонусы и стоимость…</p>}
   {error&&<div role="alert"><p>{promoCode?'Не удалось применить промокод. Оплата отключена. Проверьте код или удалите его.':'Не удалось рассчитать скидку. Оплата пока недоступна, чтобы не списать лишнее.'}</p><button data-usage-id="ReferralBonusChoice.button.1" className="min-h-11 underline" onClick={()=>setRevision(v=>v+1)}>Обновить расчёт</button></div>}
   {wallet?.testPromoAvailable&&<details className="py-2"><summary data-usage-id="ReferralBonusChoice.summary.testPromo" className="cursor-pointer">Тестовый промокод</summary><div className="mt-2 flex flex-wrap items-center gap-2"><label className="min-w-0 flex-1"><span className="sr-only">Тестовый промокод</span><input aria-label="Тестовый промокод" autoComplete="off" maxLength={64} value={promoDraft} onChange={e=>setPromoDraft(e.target.value)} className={`min-h-11 w-full rounded-lg border px-3 ${theme.surface} ${theme.border} ${theme.textPrimary}`}/></label><button data-usage-id="ReferralBonusChoice.button.applyTestPromo" type="button" className="min-h-11 px-2 underline disabled:opacity-40" disabled={!/^[A-Z0-9-]{8,64}$/i.test(promoDraft.trim())} onClick={()=>applyPromo(promoDraft.trim().toUpperCase())}>Применить код</button></div></details>}
   {promoCode&&<div className="flex flex-wrap items-center gap-2"><p>{quote?.promoDiscountKopecks!==undefined?'Тестовая скидка 99% применена. Баллы и скидка по приглашению не используются.':'Проверяем тестовый промокод…'}</p><button data-usage-id="ReferralBonusChoice.button.removeTestPromo" type="button" className="min-h-11 underline" onClick={()=>{setPromoDraft('');applyPromo('');}}>Удалить промокод</button></div>}
   {wallet?.enabled&&!promoCode&&<>
    {wallet.welcomeEligible?<p>По приглашению — скидка 5% на первую покупку.</p>:<label className="flex min-h-11 items-center gap-3"><input data-usage-id="ReferralBonusChoice.input.2" type="checkbox" className="h-5 w-5 accent-[#c9a96e]" checked={useBonuses} disabled={!ready} onChange={e=>{setReady(false);setQuote(null);setUseBonuses(e.target.checked);}}/>Применить баллы <span className="text-xs opacity-70">до 30%</span></label>}
   </>}
  </div>;
 return <>{wallet?.enabled&&<div className={`flex flex-wrap items-center justify-between gap-x-2 px-1 text-sm ${theme.textSecondary}`}><p>Бонусный баланс: <span className={theme.textPrimary}>{money(wallet.availableKopecks)} баллов</span></p><div className="flex items-center gap-1"><PublicDocumentLink document="referralRules" pinned className="inline-flex min-h-11 items-center text-xs underline underline-offset-4">Правила</PublicDocumentLink>{quote&&<button data-usage-id="ReferralBonusChoice.button.3" aria-label="Обновить расчёт" title="Обновить расчёт" className="flex min-h-11 min-w-11 items-center justify-center" onClick={()=>{setReady(false);setRevision(v=>v+1);}}><RefreshCw aria-hidden="true" size={15}/></button>}</div></div>}<ReferralNotices api={api}/>{children(quote,ready,useBonuses,control)}</>;
}
export function ReferralRenewalChoice({api,subscriptionId,onChanged}:{api:ReferralApi;subscriptionId:string;onChanged:()=>void}){
 const {theme}=useTheme();const [state,setState]=useState<ReferralRenewal|null>(null),[wallet,setWallet]=useState<ReferralWallet|null>(null),[error,setError]=useState(false),[busy,setBusy]=useState(false),[revision,setRevision]=useState(0);const sending=useRef(false),life=useRef(new AbortController());
 useEffect(()=>{const abort=new AbortController();life.current=abort;setError(false);setState(null);void Promise.all([api.renewal(subscriptionId,abort.signal),api.wallet(abort.signal)]).then(([s,w])=>{if(!abort.signal.aborted){setState(s);setWallet(w);}},()=>{if(!abort.signal.aborted)setError(true);});return()=>abort.abort();},[api,subscriptionId,revision]);
 const choose=async(selected:boolean)=>{if(!state||!wallet||sending.current)return;sending.current=true;setBusy(true);setError(false);try{const expected=selected?bonusSelection(state.priceKopecks,wallet.availableKopecks).bonusKopecks:0;await api.reserveRenewal(subscriptionId,selected,expected,life.current.signal,state);if(!life.current.signal.aborted){setRevision(v=>v+1);onChanged();}}catch{if(!life.current.signal.aborted)setError(true);}finally{sending.current=false;if(!life.current.signal.aborted)setBusy(false);}};
 if(!state)return <p role={error?'alert':'status'} className={`text-sm ${theme.textSecondary}`}>{error?'Не удалось проверить баллы для следующего списания. Обновите тарифы.':'Проверяем бонусы продления…'}</p>;
 const rulesReady=conditionalRenewalReady(state.conditionalRulesVersion,state.conditionalRulesHash,{version:PUBLIC_DOCUMENT_META.referralRules.version,hash:PUBLIC_DOCUMENT_META.referralRules.sha256});
 return <section className={`space-y-3 rounded-xl border p-4 text-sm ${theme.border} ${theme.textSecondary}`}>
  {state.requiresReconsent?<p role="status">Условия изменились. Автосписание приостановлено. {state.selected?'Снимите прежний резерв, затем подтвердите новый расчёт.':'Выберите баллы или отдельно подтвердите полную стоимость.'}</p>:<p>Следующее списание: <strong>{money(state.payableKopecks!)} ₽</strong>{state.selected?` · ${money(state.reservedKopecks)} баллов зарезервировано.`:'.'}</p>}
  {!state.selected&&wallet&&wallet.enabled&&<p>При выборе баллов с карты будет списано <strong>{money(bonusSelection(state.priceKopecks,wallet.availableKopecks).payableKopecks)} ₽</strong> вместо {money(state.priceKopecks)} ₽.</p>}
  {(wallet?.enabled||state.selected)&&<label className="flex min-h-11 items-center gap-3"><input data-usage-id="ReferralBonusChoice.input.4" type="checkbox" className="h-5 w-5 accent-[#c9a96e]" checked={state.selected} disabled={busy||!state.selected&&(!rulesReady||!wallet?.enabled||!wallet||bonusSelection(state.priceKopecks,wallet.availableKopecks).bonusKopecks===0)} onChange={e=>void choose(e.target.checked)}/>{state.requiresReconsent&&state.selected?'Снять прежний резерв':'Использовать баллы при ближайшем продлении'}</label>}
  {!state.selected&&(rulesReady?<p>Полная стоимость продления — {money(state.priceKopecks)} ₽. При возврате покупки по приглашению бонусная скидка может уменьшиться или отмениться. Списание — не выше этой полной стоимости; о пересчёте сообщим в бонусном балансе.</p>:<p>Применение баллов к продлению появится после обновления правил программы. Ранее подтверждённые скидки сохраняются.</p>)}
  {state.requiresReconsent&&!state.selected&&<button data-usage-id="ReferralBonusChoice.button.5" className="min-h-11 underline disabled:opacity-40" disabled={busy} onClick={()=>void choose(false)}>Подтвердить списание {money(state.priceKopecks)} ₽ без баллов</button>}
  <p>До 30% стоимости. Резерв нельзя потратить на другую покупку; галочку можно снять. Выбор действует только на одно продление.</p>
  <PublicDocumentLink document="referralRules" pinned className="inline-block min-h-11 py-3 underline underline-offset-4"/>
  {error&&<p role="alert">Изменение не подтверждено. Обновите данные перед повтором.</p>}
 </section>;
}
