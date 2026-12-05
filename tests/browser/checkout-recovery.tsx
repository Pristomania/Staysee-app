import React,{useMemo,useState} from 'react';import{createRoot}from'react-dom/client';
import {ThemeProvider,useTheme} from '../../src/context/ThemeContext';
import {PendingBillingOrders} from '../../src/components/payments/PendingBillingOrders';
import {saveRecoveryReference,type BillingRecoveryApi,type RecoveryOrder} from '../../src/lib/billingRecovery';
import type{LivePaymentStatus}from'../../src/lib/livePaymentStatus';
import '../../src/index.css';
const uid='11111111-1111-4111-8111-111111111111',oid='22222222-2222-4222-8222-222222222222';
const order:RecoveryOrder={orderId:oid,productId:'basic',productName:'StaySee AI: Стэйси тебя помнит, 30 дней',amountKopecks:249000,invoiceId:'2000000000000',expiresAt:'2099-12-01T00:00:00Z',addVoice:false,disposition:'resumable'};
const logs={reads:0,resumes:0,submits:0,closed:0};(window as unknown as {checkoutFixture:typeof logs}).checkoutFixture=logs;
export function Fixture(){
 const {theme,setTheme}=useTheme();const [mode,setMode]=useState('resumable'),[epoch,setEpoch]=useState(0),[tier,setTier]=useState<'free'|'basic'>('free');
 const [expiresAt,setExpiresAt]=useState(()=>new Date(Date.now()+1500).toISOString());
 const storage=useMemo(()=>{const map=new Map<string,string>();const value={getItem:(k:string)=>map.get(k)??null,setItem:(k:string,v:string)=>{map.set(k,v);},removeItem:(k:string)=>{map.delete(k);}};if(mode==='return')saveRecoveryReference(value,uid,order);return value;},[mode]);
 const api=useMemo<BillingRecoveryApi>(()=>({
  recoveries:async()=>{logs.reads++;const expiring=mode==='expiring'||mode==='expiry-unknown';const passed=Date.now()>=Date.parse(expiresAt);return mode==='empty'?[]:[{...order,expiresAt:expiring?expiresAt:order.expiresAt,disposition:expiring?(passed?(mode==='expiring'?'closed':'checking'):'resumable'):mode==='checking'?'checking':mode==='closed'?'closed':'resumable'}];},
  resumeCheckout:async()=>{logs.resumes++;const receipt=JSON.stringify({sno:'usn_income',items:[{name:order.productName,quantity:1,sum:2490,payment_method:'full_payment',payment_object:'service',tax:'none'}]});return {order,checkout:{action:'https://auth.robokassa.ru/Merchant/Index.aspx',method:'POST',fields:{MerchantLogin:'StaySee_AI',InvoiceID:order.invoiceId,OutSum:'2490.00',Description:order.productName,Receipt:encodeURIComponent(receipt),Email:'fixture@example.invalid',Culture:'ru',Encoding:'utf-8',Shp_mode:'live',Shp_shop:'StaySee_AI',SignatureValue:'a'.repeat(64),ExpirationDate:'2099-12-01T00:00:00.000Z',Recurring:'true',SuccessUrl2:'https://app.stayseeai.online/',SuccessUrl2Method:'GET',FailUrl2:'https://app.stayseeai.online/',FailUrl2Method:'GET'}}};},
  status:async()=>{const paid=mode==='return';return {version:1,currentGrant:paid,order:{id:oid,productId:'basic',purchaseKind:'new_period',amountKopecks:249000,status:paid?'applied':'pending',expiresAt:order.expiresAt,paidAt:paid?'2026-12-05T00:00:00Z':null,appliedAt:paid?'2026-12-05T00:00:00Z':null,paidUntil:paid?'2027-01-04T00:00:00Z':null},billing:{version:1,userId:uid,serverNow:'2026-12-05T00:05:00Z',usage:{tier:paid?'basic':'free',period_requests_used:0,period_started_at:'2026-12-05T00:00:00Z',last_request_at:null,unlimited_usage:false,max_conversations_override:null,access_source:paid?'purchase':'manual',paid_access_until:paid?'2027-01-04T00:00:00Z':null,first_real_purchase_at:paid?'2026-12-05T00:00:00Z':null},packs:[]}} satisfies LivePaymentStatus;},
 }),[mode,expiresAt]);
 return <main className={`min-h-[100dvh] p-4 ${theme.bg} ${theme.textPrimary}`}><div className="mx-auto max-w-xl space-y-4">
  <p className="text-sm">Локальная проверка. Вымышленные данные. Оплаты нет.</p><div id="tools" className="flex flex-wrap gap-3">{['resumable','checking','closed','failed-handoff','return','empty','expiring','expiry-unknown'].map(m=><button key={m} onClick={()=>{Object.assign(logs,{reads:0,resumes:0,submits:0,closed:0});setMode(m);setTier('free');setExpiresAt(new Date(Date.now()+1500).toISOString());setEpoch(v=>v+1);}}>{m}</button>)}{(['deep','light','mist']as const).map(t=><button key={t} onClick={()=>setTheme(t)}>{t}</button>)}</div>
  <PendingBillingOrders key={epoch} userId={uid} api={api} storage={storage} enabled localOrderId={mode==='closed'?oid:undefined} currentTier={tier} purchasedAccessUntil={tier==='basic'?'2027-01-04T00:00:00Z':null} onSubmit={async()=>{logs.submits++;if(mode==='failed-handoff')throw Error('fictional handoff failure');}} onClosed={()=>{logs.closed++;}} onRefreshPlan={async()=>{if(mode==='return')setTier('basic');}} onConversations={()=>{}}/>
 </div></main>;
}
createRoot(document.getElementById('root')!).render(<ThemeProvider><Fixture/></ThemeProvider>);
