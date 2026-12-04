import React,{useMemo,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {ThemeProvider,useTheme} from '../../src/context/ThemeContext';
import {BillingPaymentPanel} from '../../src/components/payments/BillingPaymentPanel';
import type {BillingProduct,SubscriptionState} from '../../src/lib/billingClient';
import type {LivePaymentStatus} from '../../src/lib/livePaymentStatus';
import '../../src/index.css';
const uid='11111111-1111-4111-8111-111111111111',oid='22222222-2222-4222-8222-222222222222';
const store=()=>{const map=new Map<string,string>();return {getItem:(k:string)=>map.get(k)??null,setItem:(k:string,v:string)=>{map.set(k,v);},removeItem:(k:string)=>{map.delete(k);}};};
let mode='active',cancelFails=false,submitCalls=0,createCalls=0,cancelCalls=0,statusCalls=0,resultMode='pending',scenarioReads=0;
const active:SubscriptionState={id:oid,planId:'basic',autoRenew:true,accessUntil:'2026-12-31T12:00:00Z',nextChargeAt:'2026-12-31T12:00:00Z',nextAmountRub:2490,status:'active',pendingSubscriptions:[]};
function Fixture(){
 const {theme,setTheme}=useTheme();const [product,setProduct]=useState<BillingProduct|null>('basic'),[enabled,setEnabled]=useState(false),[epoch,setEpoch]=useState(0),[out,setOut]=useState('');
 const [scenario,setScenario]=useState(false);
 const storage=useMemo(()=>{const s=store();if(scenario)s.setItem('staysee:billing:'+uid,JSON.stringify({cart:{productId:'basic',addVoice:false,offerHash:'a'.repeat(64),recurringText:'Fictional consent',fiscalText:'Fictional notice'},idempotencyKey:oid,orderId:oid,invoiceId:'2000000000001'}));return s;},[epoch,scenario]);
 const api=useMemo(()=>({
  create:async()=>{createCalls++;setOut('create='+createCalls);if(resultMode==='retry-transition')return {orderId:oid,checkout:{action:'https://example.invalid/no-navigation',method:'POST' as const,fields:{InvoiceID:'2000000000001'}}};throw Error('fixture refuses provider navigation');},
  subscription:async()=>mode==='active_pending'?{...active,pendingSubscriptions:active.autoRenew?[{id:uid,planId:'premium' as const,autoRenew:true,status:'pending' as const}]:[]}:mode==='none'?null:mode==='mixed'||mode==='failed'?{...active,status:mode==='failed'?'failed' as const:'cancelled' as const,autoRenew:false,accessUntil:mode==='failed'?null:active.accessUntil,nextChargeAt:null,pendingSubscriptions:active.autoRenew?[{id:uid,planId:'premium' as const,autoRenew:true,status:'pending' as const}]:[]}:mode==='pending'?{...active,status:'pending' as const,accessUntil:null,nextChargeAt:null,pendingSubscriptions:[{id:oid,planId:'basic' as const,autoRenew:active.autoRenew,status:'pending' as const}]}:{...active},
  cancel:async()=>{cancelCalls++;setOut('cancel='+cancelCalls);if(cancelFails)throw Error('fixture rejection');active.autoRenew=false;active.nextChargeAt=null;return true;},
  status:async()=>{statusCalls++;scenarioReads++;setOut('status='+statusCalls);const status=resultMode==='delayed'?(scenarioReads>1?'applied':'pending'):resultMode==='historical'?'applied':resultMode==='retry-transition'?'pending':resultMode;return {order:{id:oid,productId:'basic',purchaseKind:'new_period',amountKopecks:249000,status,expiresAt:'2026-12-31T12:00:00Z',paidAt:status==='applied'||status==='paid_unfulfilled'?'2026-12-02T00:00:00Z':null,appliedAt:status==='applied'?'2026-12-02T00:00:00Z':null,paidUntil:status==='applied'?'2027-01-01T00:00:00Z':null},version:1,currentGrant:resultMode==='delayed'&&status==='applied',billing:{version:1,userId:uid,serverNow:'2026-12-03T00:00:00Z',usage:{tier:'free',period_requests_used:0,period_started_at:'2026-12-03T00:00:00Z',last_request_at:null,unlimited_usage:false,max_conversations_override:null,access_source:'manual',paid_access_until:null,first_real_purchase_at:null},packs:[]}} as LivePaymentStatus;},
 }),[epoch]);
 return <main className={`min-h-[100dvh] px-4 py-6 ${theme.bg} ${theme.textPrimary}`}><div className="mx-auto max-w-xl">
  <p className="mb-4 text-sm">Локальная проверка · вымышленные данные · деньги не списываются</p>
  <aside className="mb-6 flex flex-wrap gap-3 text-sm" id="tools">
   <button onClick={()=>setProduct('basic')}>Тариф</button><button onClick={()=>setProduct('pack100')}>Пакет</button><button onClick={()=>setProduct(null)}>Управление</button>
   <button onClick={()=>{mode='pending';active.autoRenew=true;setProduct(null);setScenario(false);setEpoch(e=>e+1);}}>Не оплачена</button><button onClick={()=>{mode='active';active.autoRenew=true;active.nextChargeAt=active.accessUntil;setProduct(null);setScenario(false);setEpoch(e=>e+1);}}>Активная</button>
   <button onClick={()=>{mode='active_pending';active.autoRenew=true;active.nextChargeAt=active.accessUntil;setProduct(null);setScenario(false);setEpoch(e=>e+1);}}>Активная + ожидающая</button>
   {['mixed','failed'].map(m=><button key={m} onClick={()=>{mode=m;active.autoRenew=true;setProduct(null);setScenario(false);setEpoch(e=>e+1);}}>{m==='mixed'?'Отменённая + ожидающая':'Неудача + ожидающая'}</button>)}
   {['delayed','historical','expired','paid_unfulfilled'].map((m,i)=><button key={m} onClick={()=>{resultMode=m;scenarioReads=0;setProduct(null);setScenario(true);setEpoch(e=>e+1);}}>{['Ожидание → успех','Старый платёж','Истёк','Нужна проверка'][i]}</button>)}
   <button onClick={()=>{resultMode='retry-transition';scenarioReads=0;setEnabled(true);setProduct(null);setScenario(true);setEpoch(e=>e+1);}}>Ошибка перехода в кассу</button>
   <button onClick={()=>{cancelFails=!cancelFails;setOut('Ошибка отмены: '+cancelFails);}}>Ошибка отмены</button><button onClick={()=>setEnabled(v=>!v)}>Переключить стенд</button>
   {(['deep','light','mist'] as const).map((t,i)=><button key={t} onClick={()=>setTheme(t)}>{['Тёмная','Светлая','Туман'][i]}</button>)}
  </aside>
  <BillingPaymentPanel key={epoch} userId={uid} api={api} storage={storage} enabled={enabled} productId={product} currentTier="free" onClose={()=>setProduct(null)} onCheckout={async()=>{submitCalls++;setOut('submit='+submitCalls);if(resultMode==='retry-transition')throw Error('fictional provider transition failure');}} onConversations={()=>setOut('К беседам')} onRefreshPlan={async()=>{}}/>
  <output id="out" className="block break-all text-xs">{out}</output><output id="counts" className="block break-all text-xs">{JSON.stringify({createCalls,submitCalls,cancelCalls,statusCalls})}</output>
 </div></main>;
}
createRoot(document.getElementById('root')!).render(<React.StrictMode><ThemeProvider><Fixture/></ThemeProvider></React.StrictMode>);
