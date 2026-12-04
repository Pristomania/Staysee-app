import {useRef,useState,type FormEvent} from 'react';
import {useAdmin} from '../adminContext';
import {useAdminLoad} from '../useAdminLoad';
import {Notice,Pager,SectionTitle,Table} from '../ui';
import {formatMoscow} from '../../lib/admin/format';
import {PLANS} from '../../lib/plans';

export interface AdminBillingOrder {
 order_id:string;user_id:string|null;email:string|null;invoice_id:string;product_id:'basic'|'premium'|'pack100'|'voice60';amount_kopecks:number;paid_at:string;refunded_at:string|null;
}
type Page={total:number;rows:AdminBillingOrder[]};
const productName=(id:AdminBillingOrder['product_id'])=>id==='pack100'?'100 сообщений':id==='voice60'?'60 минут голоса':PLANS[id].label;
const rub=(amount:number)=>(amount/100).toLocaleString('ru-RU',{style:'currency',currency:'RUB'});

/** This records a completed provider refund. It never requests or transfers money. */
export function BillingSection(){
 const {call}=useAdmin();
 const [typed,setTyped]=useState(''),[search,setSearch]=useState(''),[offset,setOffset]=useState(0);
 const orders=useAdminLoad<Page>('billing_orders',{search,limit:50,offset});
 const [pending,setPending]=useState<{order:AdminBillingOrder;requestId:string}|null>(null),[confirmed,setConfirmed]=useState(false),[busy,setBusy]=useState(false),[notice,setNotice]=useState<string|null>(null);
 const sending=useRef(false);
 function filter(event:FormEvent){event.preventDefault();setOffset(0);setSearch(typed.trim());}
 function ask(order:AdminBillingOrder){if(sending.current||order.refunded_at)return;setPending({order,requestId:crypto.randomUUID()});setConfirmed(false);setNotice(null);}
 async function save(){
  if(!pending||!confirmed||sending.current)return;
  sending.current=true;setBusy(true);setNotice(null);
  try{
   const o=pending.order;
   const result=await call<{recorded:boolean;orderId:string;amountKopecks:number}>('confirm_full_refund',{order_id:o.order_id,user_id:o.user_id,invoice_id:o.invoice_id,amount_kopecks:o.amount_kopecks,request_id:pending.requestId});
   if(!result.ok||result.data.recorded!==true||result.data.orderId!==o.order_id||result.data.amountKopecks!==o.amount_kopecks){setNotice('Подтверждение учёта не получено. Обновите список перед повтором; не делайте повторный возврат денег.');return;}
   setPending(null);setConfirmed(false);orders.reload();setNotice('Выполненный возврат учтён. Проверьте обновлённый статус заказа.');
  }catch{setNotice('Результат сохранения неизвестен. Обновите список перед повтором; повторять возврат денег не нужно.');}
  finally{sending.current=false;setBusy(false);}
 }
 return <section>
  <SectionTitle>Платежи и ручные возвраты</SectionTitle>
  <Notice>Деньги возвращаются в Робокассе по обращению клиента. Здесь подтверждается уже выполненный полный возврат и закрывается только доступ или пакет этого заказа. Частичный возврат требует отдельной проверки доступа.</Notice>
  <form onSubmit={filter} className="mb-4 flex flex-wrap gap-2"><label className="text-sm">Номер счёта или начало почты <input value={typed} onChange={e=>setTyped(e.target.value)} maxLength={100} className="ml-2 rounded border border-neutral-300 px-2 py-1"/></label><button className="rounded border border-neutral-300 px-3 py-1 text-sm">Найти</button><button type="button" onClick={orders.reload} className="rounded border border-neutral-300 px-3 py-1 text-sm">Обновить</button></form>
  {notice&&<p role="status" className="my-3 text-sm">{notice}</p>}
  {pending&&<div role="region" aria-label="Подтверждение выполненного возврата" className="mb-5 space-y-3 rounded-lg border border-amber-300 bg-amber-50 p-4">
   <h3 className="font-semibold">Учесть полный возврат за «{productName(pending.order.product_id)}»?</h3>
   <p className="text-sm">Счёт №{pending.order.invoice_id} · {pending.order.email??'Удалённый аккаунт'} · {rub(pending.order.amount_kopecks)}.</p>
   <p className="text-sm">Средства эта кнопка не переводит. После подтверждения возвращённый тариф или пакет перестанет быть доступен. Остальные покупки, беседы и память не удаляются.</p>
   <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={confirmed} disabled={busy} onChange={e=>setConfirmed(e.target.checked)}/>Полный возврат этой суммы уже успешно выполнен в Робокассе.</label>
   <div className="flex gap-3"><button type="button" disabled={busy} onClick={()=>{setPending(null);setConfirmed(false);}} className="rounded border border-neutral-300 px-3 py-2 text-sm disabled:opacity-40">Не изменять</button><button type="button" disabled={!confirmed||busy} onClick={()=>void save()} className="rounded bg-neutral-900 px-3 py-2 text-sm text-white disabled:opacity-40">{busy?'Сохраняем…':'Подтвердить выполненный возврат'}</button></div>
  </div>}
  {orders.loading&&<Notice>Загружаем платежи…</Notice>}
  {orders.error&&<Notice tone="error">{orders.error}</Notice>}
  {orders.data&&<><Table head={['Счёт','Аккаунт','Покупка','Сумма','Оплата','Возврат']}>
   {orders.data.rows.map(o=><tr key={o.order_id} className="border-t border-neutral-100"><td className="p-3">{o.invoice_id}</td><td className="p-3">{o.email??'Удалённый аккаунт'}</td><td className="p-3">{productName(o.product_id)}</td><td className="p-3">{rub(o.amount_kopecks)}</td><td className="p-3">{formatMoscow(o.paid_at)}</td><td className="p-3">{o.refunded_at?<span>Учтён {formatMoscow(o.refunded_at)}</span>:<button type="button" disabled={busy||orders.loading} onClick={()=>ask(o)} className="rounded border border-neutral-300 px-3 py-2 text-sm disabled:opacity-40">Полный возврат выполнен</button>}</td></tr>)}
  </Table><Pager total={orders.data.total} limit={50} offset={offset} onChange={setOffset}/></>}
 </section>;
}
