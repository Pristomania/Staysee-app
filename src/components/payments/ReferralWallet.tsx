import {useEffect,useRef,useState} from 'react';
import {useTheme} from '../../context/ThemeContext';
import type {ReferralWallet as Wallet} from '../../lib/referralTypes';
import type {ReferralApi} from './ReferralBonusChoice';
import {REFERRAL_CAPTURE_KEY,readReferralInvitation,referralMoney as money} from '../../lib/referralViewModel';
export function ReferralWallet({api}:{api:ReferralApi}){
 const {theme}=useTheme();const [wallet,setWallet]=useState<Wallet|null>(null),[error,setError]=useState(false),[code,setCode]=useState(()=>readReferralInvitation(window.sessionStorage)??''),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[revision,setRevision]=useState(0);const life=useRef(new AbortController()),sending=useRef(false);
 useEffect(()=>{const abort=new AbortController();life.current=abort;setError(false);void api.wallet(abort.signal).then(w=>{if(!abort.signal.aborted)setWallet(w);},()=>{if(!abort.signal.aborted)setError(true);});return()=>abort.abort();},[api,revision]);
 if(error)return <section role="alert" className="text-sm">Не удалось загрузить бонусный счёт. <button className="min-h-11 underline" onClick={()=>setRevision(v=>v+1)}>Повторить</button></section>;
 if(!wallet)return <p role="status" className="text-sm">Загружаем бонусный счёт…</p>;
 if(!wallet.enabled&&wallet.availableKopecks===0&&wallet.pendingKopecks===0&&wallet.reservedKopecks===0)return null;
 const claim=async()=>{if(sending.current)return;sending.current=true;setBusy(true);setNotice('');try{await api.claim(code,life.current.signal);if(!life.current.signal.aborted){window.sessionStorage.removeItem(REFERRAL_CAPTURE_KEY);setRevision(v=>v+1);setNotice('Приглашение принято. Скидка 5% будет доступна на первую покупку.');}}catch{if(!life.current.signal.aborted)setNotice('Не удалось принять приглашение. Проверьте код; оно доступно только до первой покупки.');}finally{sending.current=false;if(!life.current.signal.aborted)setBusy(false);}};
 return <section className={`space-y-4 rounded-2xl border p-5 ${theme.surface} ${theme.border} ${theme.textPrimary}`}>
  <h2 className="text-xl">Ваши баллы</h2><p className="text-2xl">{money(wallet.availableKopecks)} <span className="text-base">баллов</span></p>
  <p className={`text-sm ${theme.textSecondary}`}>1 балл = 1 ₽ скидки. Применяйте к тарифу, сообщениям или минутам — до 30% стоимости.</p>
  {wallet.pendingKopecks>0&&<p className="text-sm">Ожидают начисления: {money(wallet.pendingKopecks)} · доступны через 72 часа после оплаты друга.</p>}
  {wallet.reservedKopecks>0&&<p className="text-sm">Зарезервировано: {money(wallet.reservedKopecks)} баллов.</p>}
  {wallet.availableKopecks<0&&<p className="text-sm">Баланс скорректирован после возврата. Следующие начисления покроют разницу; с карты ничего за это не списывается.</p>}
  {wallet.enabled&&wallet.code&&<div className="space-y-2"><p className="text-sm">Другу — скидка 5% на первую покупку. Вам — 5% баллами от его первой оплаты.</p><button className={`min-h-11 rounded-xl border px-4 py-2 text-sm ${theme.btnBorder}`} onClick={()=>{void navigator.clipboard.writeText('https://app.stayseeai.online/?ref='+wallet.code).then(()=>setNotice('Ссылка скопирована.'),()=>setNotice('Не удалось скопировать ссылку. Код приглашения: '+wallet.code));}}>Скопировать приглашение</button><p className="text-sm">Приглашений принято: {wallet.invitationCount}</p></div>}
  {wallet.enabled&&!wallet.welcomeEligible&&<details><summary className="min-h-11 cursor-pointer py-3 text-sm">У меня есть код приглашения</summary><label className="block text-sm">Код<input value={code} onChange={e=>setCode(e.target.value.trim().toLowerCase())} maxLength={32} className={`mt-2 block w-full min-w-0 rounded-xl border p-3 ${theme.inputBg} ${theme.inputBorder}`}/></label><button disabled={busy||!/^[a-f0-9]{32}$/.test(code)} onClick={()=>void claim()} className="min-h-11 px-3 text-sm underline disabled:opacity-40">Применить приглашение</button></details>}
  {wallet.welcomeEligible&&<p className="text-sm">Вам доступна скидка 5% на первую покупку по приглашению.</p>}
  {notice&&<p role="status" className="break-words text-sm">{notice}</p>}
 </section>;
}
