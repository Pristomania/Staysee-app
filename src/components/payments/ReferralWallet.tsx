import {useEffect,useRef,useState} from 'react';
import {useTheme} from '../../context/ThemeContext';
import type {ReferralWallet as Wallet} from '../../lib/referralTypes';
import type {ReferralApi} from './ReferralBonusChoice';
import type {ReferralHistoryRow} from '../../lib/referralClient';
import {REFERRAL_CAPTURE_KEY,readReferralInvitation,referralMoney as money} from '../../lib/referralViewModel';
import {PublicDocumentLink} from '../legal/PublicLegalLinks';
import {ReferralNotices} from './ReferralNotices';
import {ReferralInvitationActions} from './ReferralInvitationActions';
export function ReferralWallet({api}:{api:ReferralApi}){
 const {theme}=useTheme();const [wallet,setWallet]=useState<Wallet|null>(null),[error,setError]=useState(false),[code,setCode]=useState(()=>readReferralInvitation(window.sessionStorage)??''),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[revision,setRevision]=useState(0);const life=useRef(new AbortController()),sending=useRef(false);
 useEffect(()=>{const abort=new AbortController();life.current=abort;setError(false);void api.wallet(abort.signal).then(w=>{if(!abort.signal.aborted)setWallet(w);},()=>{if(!abort.signal.aborted)setError(true);});return()=>abort.abort();},[api,revision]);
 if(error)return <section role="alert" className="text-sm">Не удалось загрузить бонусный счёт. <button data-usage-id="ReferralWallet.button.1" className="min-h-11 underline" onClick={()=>setRevision(v=>v+1)}>Повторить</button></section>;
 if(!wallet)return <p role="status" className="text-sm">Загружаем бонусный счёт…</p>;
 if(!wallet.enabled&&wallet.availableKopecks===0&&wallet.pendingKopecks===0&&wallet.reservedKopecks===0)return <ReferralNotices api={api}/>;
 const claim=async()=>{if(sending.current)return;sending.current=true;setBusy(true);setNotice('');try{await api.claim(code,life.current.signal);if(!life.current.signal.aborted){window.sessionStorage.removeItem(REFERRAL_CAPTURE_KEY);setRevision(v=>v+1);setNotice('Приглашение принято. Скидка 5% будет доступна на первую покупку.');}}catch{if(!life.current.signal.aborted)setNotice('Не удалось принять приглашение. Проверьте код; оно доступно только до первой покупки.');}finally{sending.current=false;if(!life.current.signal.aborted)setBusy(false);}};
 return <section className={`space-y-3 ${theme.textPrimary}`}>
  <details className={`rounded-xl border px-4 ${theme.border}`}><summary data-usage-id="ReferralWallet.summary.2" className="min-h-11 cursor-pointer py-3 text-sm">Бонусный баланс <strong className="ml-3 font-medium">{money(wallet.availableKopecks)} баллов</strong></summary><div className="space-y-3 pb-4">
  <PublicDocumentLink document="referralRules" pinned className="inline-block min-h-11 py-3 text-sm underline underline-offset-4"/>
  <p className={`text-sm ${theme.textSecondary}`}>1 балл = 1 ₽ скидки. Применяйте к тарифу, сообщениям или минутам — до 30% стоимости.</p>
  {wallet.pendingKopecks>0&&<p className="text-sm">Ожидают начисления: {money(wallet.pendingKopecks)} · доступны через 72 часа после оплаты друга.</p>}
  {wallet.reservedKopecks>0&&<p className="text-sm">Зарезервировано: {money(wallet.reservedKopecks)} баллов.</p>}
  {wallet.availableKopecks<0&&<p className="text-sm">Баланс скорректирован после возврата. Следующие начисления покроют разницу; с карты ничего за это не списывается.</p>}
  {wallet.enabled&&wallet.code&&<div className="space-y-2"><p className="text-sm">Другу — скидка 5% на первую покупку. Вам — 5% баллами от его первой оплаты.</p><ReferralInvitationActions key={wallet.code} code={wallet.code}/><p className="text-sm">Приглашений принято: {wallet.invitationCount}</p></div>}
  {wallet.enabled&&!wallet.welcomeEligible&&<details><summary data-usage-id="ReferralWallet.summary.3" className="min-h-11 cursor-pointer py-3 text-sm">У меня есть код приглашения</summary><label className="block text-sm">Код<input value={code} onChange={e=>setCode(e.target.value.trim().toLowerCase())} maxLength={32} className={`mt-2 block w-full min-w-0 rounded-xl border p-3 ${theme.inputBg} ${theme.inputBorder}`}/></label><button data-usage-id="ReferralWallet.button.4" disabled={busy||!/^[a-f0-9]{32}$/.test(code)} onClick={()=>void claim()} className="min-h-11 px-3 text-sm underline disabled:opacity-40">Принять приглашение и правила</button></details>}
  {wallet.welcomeEligible&&<p className="text-sm">Вам доступна скидка 5% на первую покупку по приглашению.</p>}
  <details><summary data-usage-id="ReferralWallet.summary.5" className="min-h-11 cursor-pointer py-3 text-sm">История баллов</summary><ReferralHistory api={api}/></details>
  {notice&&<p role="status" className="break-words text-sm">{notice}</p>}
  </div></details>
  <ReferralNotices api={api}/>
 </section>;
}
function ReferralHistory({api}:{api:ReferralApi}){
 const [rows,setRows]=useState<ReferralHistoryRow[]|null>(null),[offset,setOffset]=useState(0),[error,setError]=useState(false);
 useEffect(()=>{const abort=new AbortController();setRows(null);setError(false);void api.history(offset,abort.signal).then(result=>{if(!abort.signal.aborted)setRows(result);},()=>{if(!abort.signal.aborted)setError(true);});return()=>abort.abort();},[api,offset]);
 if(error)return <p role="alert" className="text-sm">Не удалось загрузить историю. Обновите бонусный счёт.</p>;
 if(!rows)return <p role="status" className="text-sm">Загружаем историю…</p>;
 const labels:Record<string,string>={pending:'Ожидает начисления',mature:'Начислено',reserve:'Зарезервировано',release:'Резерв снят',spend:'Использовано',refund:'Корректировка после возврата',adjustment:'Ручная корректировка',service_cover:'Компенсация сервиса',reserve_correction:'Перерасчёт резерва'};
 return <div className="space-y-3 text-sm">{rows.length===0&&<p>Операций пока нет.</p>}<ul className="space-y-3">{rows.map(row=>{const amount=row.kind==='reserve'?row.reservedDeltaKopecks:row.kind==='spend'?-row.reservedDeltaKopecks:row.kind==='pending'?row.pendingDeltaKopecks:row.availableDeltaKopecks+row.pendingDeltaKopecks*(row.kind==='refund'?1:0);return <li key={row.id}><p>{labels[row.kind]}: {money(amount)} баллов</p><p className="text-xs opacity-70">{new Date(row.createdAt).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'})} МСК</p></li>;})}</ul><div className="flex gap-4"><button data-usage-id="ReferralWallet.button.6" className="min-h-11 underline disabled:opacity-40" disabled={offset===0} onClick={()=>setOffset(v=>Math.max(0,v-20))}>Новее</button><button data-usage-id="ReferralWallet.button.7" className="min-h-11 underline disabled:opacity-40" disabled={rows.length<20||offset>=10000} onClick={()=>setOffset(v=>v+20)}>Старее</button></div></div>;
}
