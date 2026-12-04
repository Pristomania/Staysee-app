import {useRef,useState,type FormEvent} from 'react';
import {useAdmin} from '../adminContext';
import {useAdminLoad} from '../useAdminLoad';
import {Notice,Pager,SectionTitle,Table} from '../ui';
import {parseReferralMoneyInput,referralMoney as money} from '../../lib/referralViewModel';
import {ReferralExpenses} from './ReferralExpenses';
type Row={user_id:string;email:string|null;free_kopecks:number;pending_kopecks:number;reserved_kopecks:number;invitations:number};
type Report={enabled:boolean;total:number;rows:Row[];operations:{maturedKopecks:number;spentKopecks:number;restoredKopecks:number;reversedKopecks:number}};
type Pending={action:'referral_adjust'|'referral_reconcile_refund';params:Record<string,unknown>;summary:string};
const uuid=(v:string)=>/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v);
const day=(date:Date)=>date.toLocaleDateString('en-CA',{timeZone:'Europe/Moscow'});
export function ReferralsSection(){
 const {call}=useAdmin();const [since,setSince]=useState(()=>day(new Date(Date.now()-30*86400000))),[until,setUntil]=useState(()=>day(new Date()));
 const [typed,setTyped]=useState(''),[search,setSearch]=useState(''),[offset,setOffset]=useState(0);
 const sinceAt=new Date(since+'T00:00:00+03:00'),end=new Date(until+'T00:00:00+03:00');end.setUTCDate(end.getUTCDate()+1);
 const valid=Number.isFinite(sinceAt.getTime())&&Number.isFinite(end.getTime())&&end>sinceAt;
 const data=useAdminLoad<Report>('referral_report',{since:valid?sinceAt.toISOString():'invalid',until:valid?end.toISOString():'invalid',search,limit:50,offset});
 const [mode,setMode]=useState<'adjust'|'refund'>('adjust'),[user,setUser]=useState(''),[amount,setAmount]=useState(''),[reason,setReason]=useState(''),[order,setOrder]=useState(''),[invoice,setInvoice]=useState('');
 const [pending,setPending]=useState<Pending|null>(null),[confirmed,setConfirmed]=useState(false),[busy,setBusy]=useState(false),[notice,setNotice]=useState('');const sending=useRef(false);
 const ask=(event:FormEvent)=>{event.preventDefault();if(sending.current)return;setNotice('');try{
  const parsed=parseReferralMoneyInput(amount);if(!uuid(user)||parsed===0||mode==='refund'&&(parsed<0||!uuid(order)||!/^[1-9]\d{0,15}$/.test(invoice))||mode==='adjust'&&reason.trim().length<8)throw Error();
  const params={user_id:user,amount_kopecks:parsed,request_id:crypto.randomUUID(),...(mode==='adjust'?{reason:reason.trim()}:{order_id:order,invoice_id:invoice})};
  setPending({action:mode==='adjust'?'referral_adjust':'referral_reconcile_refund',params,summary:mode==='adjust'?`Изменить баланс аккаунта ${user} на ${money(parsed)} баллов. Причина: ${reason.trim()}`:`Зафиксировать для заказа ${order}, счёта ${invoice} суммарный возврат ${money(parsed)} ₽. Это корректирует только баллы, не переводит деньги и не меняет оплаченные права.`});setConfirmed(false);
 }catch{setNotice('Проверьте UUID аккаунта, сумму до двух знаков после запятой и обязательные поля.');}};
 const save=async()=>{if(!pending||!confirmed||sending.current)return;sending.current=true;setBusy(true);setNotice('');try{const result=await call<{recorded:boolean}>(pending.action,pending.params);if(!result.ok||result.data.recorded!==true){setNotice('Сохранение не подтверждено. Не создавайте новую корректировку: обновите данные и сверяйте прежнюю операцию.');return;}setPending(null);setConfirmed(false);data.reload();setNotice('Операция учтена.');}catch{setNotice('Результат неизвестен. Сверьте операцию перед повтором; прежний идентификатор сохранён.');}finally{sending.current=false;setBusy(false);}};
 const input='min-h-11 min-w-0 max-w-full rounded border border-neutral-300 px-3 py-2 text-sm';
 return <section><SectionTitle>Реферальные баллы</SectionTitle>
  <Notice>5% другу на первую покупку, 5% пригласившему через 72 часа. Списание до 30%. Этот раздел не включает программу и не выполняет банковские списания или возвраты.</Notice>
  <form className="my-4 flex flex-wrap gap-3" onSubmit={e=>{e.preventDefault();setSearch(typed.trim());setOffset(0);}}><label>С <input type="date" className={input} value={since} onChange={e=>setSince(e.target.value)}/></label><label>По <input type="date" className={input} value={until} onChange={e=>setUntil(e.target.value)}/></label><input aria-label="Начало почты или UUID" className={input} value={typed} onChange={e=>setTyped(e.target.value)} maxLength={100}/><button className={input}>Найти</button><button type="button" className={input} onClick={data.reload}>Обновить</button></form>
  {!valid&&<Notice tone="error">Проверьте даты.</Notice>}
  {data.loading&&<Notice tone="quiet">Загружаем…</Notice>}
  {data.error&&<Notice tone="error">Не удалось загрузить бонусные операции.</Notice>}
  {data.data&&<><p className="my-3 text-sm">Программа: {data.data.enabled?'включена':'выключена'}. Операции за выбранный период, по Москве.</p><div className="mb-5 grid gap-2 text-sm sm:grid-cols-2"><p>Созрело: {money(Number(data.data.operations.maturedKopecks))}</p><p>Использовано: {money(Number(data.data.operations.spentKopecks))}</p><p>Восстановлено после возврата: {money(Number(data.data.operations.restoredKopecks))}</p><p>Отменено наград после возврата: {money(Number(data.data.operations.reversedKopecks))}</p></div><h3 className="mb-2">Текущие балансы</h3><Table head={['Аккаунт','Доступно','Ожидает','В резерве','Приглашений']}>
   {data.data.rows.map(row=><tr key={row.user_id}><td className="break-all p-2 text-xs">{row.email??row.user_id}</td><td className="p-2">{money(Number(row.free_kopecks))}</td><td className="p-2">{money(Number(row.pending_kopecks))}</td><td className="p-2">{money(Number(row.reserved_kopecks))}</td><td className="p-2">{row.invitations}</td></tr>)}
  </Table><Pager total={data.data.total} limit={50} offset={offset} onChange={setOffset}/></>}
  {valid&&<ReferralExpenses key={since+until} since={sinceAt.toISOString()} until={end.toISOString()}/>}
  <details className="my-6 rounded border p-4"><summary className="min-h-11 cursor-pointer">Ручная корректировка и учёт возврата</summary>
   <form onSubmit={ask} className="mt-3 grid min-w-0 gap-3"><select aria-label="Вид операции" className={input+' w-full'} value={mode} onChange={e=>setMode(e.target.value as 'adjust'|'refund')}><option value="adjust">Корректировка баллов</option><option value="refund">Баллы после выполненного частичного возврата</option></select>
    <label>UUID аккаунта<input required className={input+' block w-full'} value={user} onChange={e=>setUser(e.target.value.trim())}/></label><label>{mode==='adjust'?'Изменение баллов, со знаком минус для уменьшения':'Всего возвращено рублей по заказу, включая прежние возвраты'}<input required inputMode="decimal" className={input+' block w-full'} value={amount} onChange={e=>setAmount(e.target.value)}/></label>
    {mode==='adjust'?<label>Причина<textarea required minLength={8} maxLength={300} className={input+' block w-full'} value={reason} onChange={e=>setReason(e.target.value)}/></label>:<><label>UUID заказа<input required className={input+' block w-full'} value={order} onChange={e=>setOrder(e.target.value.trim())}/></label><label>Номер счёта<input required className={input+' block w-full'} value={invoice} onChange={e=>setInvoice(e.target.value.trim())}/></label><p className="text-sm">Полный возврат оформляется на вкладке «Платежи» и корректирует баллы автоматически. Здесь — только сверка баллов после частичного возврата; оплаченный доступ нужно проверить отдельно.</p></>}
    <button className={input} disabled={busy||pending!==null}>Проверить операцию</button>
   </form>
  </details>
  {pending&&<section aria-label="Подтверждение корректировки" className="my-4 space-y-3 rounded border border-amber-400 p-4"><p className="break-words text-sm">{pending.summary}</p><label className="flex min-h-11 items-center gap-3"><input type="checkbox" checked={confirmed} disabled={busy} onChange={e=>setConfirmed(e.target.checked)}/>Данные сверены, подтверждаю корректировку.</label><div className="flex flex-wrap gap-3"><button className={input} disabled={busy||!confirmed} onClick={()=>void save()}>Подтвердить</button><button className={input} disabled={busy} onClick={()=>setPending(null)}>Отмена</button></div></section>}
  {notice&&<p role="status" className="text-sm">{notice}</p>}
 </section>;
}
