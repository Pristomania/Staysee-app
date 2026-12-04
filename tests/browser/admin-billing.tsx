import {useMemo,useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {AdminContext} from '../../src/admin/adminContext';
import type {AdminCallResult} from '../../src/lib/admin/adminApi';
import {BillingSection,type AdminBillingOrder} from '../../src/admin/sections/BillingSection';
import '../../src/index.css';
const uid='11111111-1111-4111-8111-111111111111';
const rows:AdminBillingOrder[]=(['basic','premium','pack100','voice60'] as const).map((id,i)=>({order_id:`22222222-2222-4222-8222-22222222222${i}`,user_id:uid,email:'fictional@example.invalid',invoice_id:String(2000000000100+i),product_id:id,amount_kopecks:[249000,490000,99000,39000][i],paid_at:'2026-12-04T00:00:00Z',refunded_at:null}));
function Fixture(){
 const [writes,setWrites]=useState(0),[payload,setPayload]=useState('');const fail=useRef(false);
 const context=useMemo(()=>({labels:[],call:async<T,>(action:string,params:Record<string,unknown>={}):Promise<AdminCallResult<T>>=>{
  if(action==='billing_orders')return {ok:true,data:{total:rows.length,rows:[...rows]} as T};
  if(action==='confirm_full_refund'){
   setWrites(v=>v+1);setPayload(JSON.stringify(params));
   if(fail.current)return {ok:false,status:500,reason:'admin_call_failed'};
   const row=rows.find(o=>o.order_id===params.order_id);
   if(!row||row.invoice_id!==params.invoice_id||row.amount_kopecks!==params.amount_kopecks)return {ok:false,status:400,reason:'refund_amount_mismatch'};
   row.refunded_at='2026-12-04T00:30:00Z';return {ok:true,data:{recorded:true,orderId:row.order_id,amountKopecks:row.amount_kopecks} as T};
  }
  return {ok:false,status:400,reason:'bad_request'};
 }}),[]);
 return <main className="min-h-screen bg-neutral-50 p-6 text-neutral-900"><p>Только вымышленные данные. Деньги и настоящие пакеты не меняются.</p><button onClick={()=>{fail.current=!fail.current;}}>Эмуляция ошибки</button><output id="writes">Запросов изменения: {writes}</output><output id="payload">{payload}</output><AdminContext.Provider value={context}><BillingSection/></AdminContext.Provider></main>;
}
createRoot(document.getElementById('root')!).render(<Fixture/>);
