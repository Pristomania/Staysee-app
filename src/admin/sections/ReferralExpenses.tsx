import {useState} from 'react';
import {useAdminLoad} from '../useAdminLoad';
import {Notice,Pager,Table} from '../ui';
import {referralMoney as money} from '../../lib/referralViewModel';
type Cost={id:string;user_id:string|null;source_order_id:string|null;reservation_id:string|null;amount_kopecks:number;recovered_kopecks:number;state:'committed'|'realized'|'cancelled';created_at:string;settled_at:string|null};
type Report={total:number;totals:{realizedKopecks:number;committedKopecks:number;cancelledKopecks:number};rows:Cost[]};
export function ReferralExpenses({since,until}:{since:string;until:string}){
 const [offset,setOffset]=useState(0);const data=useAdminLoad<Report>('referral_expenses',{since,until,limit:20,offset});
 const labels={committed:'Обязательство',realized:'Расход',cancelled:'Отменено'};
 return <section className="my-6 space-y-3"><h3>Скидки за счёт сервиса</h3>
  <Notice tone="quiet">Внутренний учёт стоимости сохранённых скидок после возвратов по приглашениям, не налоговый учёт и не комиссия эквайринга. Период — дата записи; состояния показываются на текущий момент.</Notice>
  <button className="min-h-11 text-sm underline" onClick={data.reload}>Обновить расходы</button>
  {data.loading&&<p>Загружаем расходы…</p>}{data.error&&<Notice tone="error">Не удалось загрузить расходы.</Notice>}
  {data.data&&<><div className="grid gap-2 text-sm sm:grid-cols-2"><p>Расход сервиса: {money(Number(data.data.totals.realizedKopecks))} ₽</p><p>Зафиксированные обязательства: {money(Number(data.data.totals.committedKopecks))} ₽</p><p>Отменённые обязательства: {money(Number(data.data.totals.cancelledKopecks))} ₽</p></div>
   <Table head={['Дата','Аккаунт / исходный заказ','Сумма','Состояние']}>{data.data.rows.map(row=><tr key={row.id}><td className="p-2 text-xs">{new Date(row.created_at).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'})}</td><td className="break-all p-2 text-xs">{row.user_id??'Удалённый аккаунт'}<br/>{row.source_order_id??'—'}</td><td className="p-2">{money(Number(row.amount_kopecks)-Number(row.recovered_kopecks))} ₽{Number(row.recovered_kopecks)>0&&<p className="text-xs">Скорректировано: {money(Number(row.recovered_kopecks))} ₽</p>}</td><td className="p-2">{labels[row.state]}</td></tr>)}</Table>
   <Pager total={data.data.total} limit={20} offset={offset} onChange={setOffset}/>
  </>}
 </section>;
}
