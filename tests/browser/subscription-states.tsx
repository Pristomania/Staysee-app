import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import {ThemeProvider,useTheme} from '../../src/context/ThemeContext';
import {BillingPaymentPanel} from '../../src/components/payments/BillingPaymentPanel';
import type {BillingProduct,SubscriptionState} from '../../src/lib/billingClient';
import {CurrentTariffTerms} from '../../src/components/payments/CurrentTariffTerms';
import '../../src/index.css';
const id='11111111-1111-4111-8111-111111111111',pendingId='22222222-2222-4222-8222-222222222222',term='2099-12-31T12:00:00Z';
const original:SubscriptionState={id,planId:'basic',autoRenew:true,accessUntil:term,nextChargeAt:term,nextAmountRub:2490,status:'active',pendingSubscriptions:[]};
const cases=[
 {label:'Возврат / срок завершён',tier:'free',sub:{...original,autoRenew:false,accessUntil:'2026-12-04T05:36:32.338308Z',nextChargeAt:null,status:'cancelled'}},
 {label:'Автопродление отключено, срок действует',tier:'basic',sub:{...original,autoRenew:false,nextChargeAt:null,status:'cancelled'}},
 {label:'Неуспешное продление, прежний срок действует',tier:'basic',sub:{...original,autoRenew:false,nextChargeAt:null,status:'failed'}},
 {label:'Заменённая подписка',tier:'premium',sub:{...original,autoRenew:false,nextChargeAt:null,status:'replaced'}},
 {label:'Ожидает оплаты',tier:'free',sub:{...original,accessUntil:null,nextChargeAt:null,status:'pending',pendingSubscriptions:[{id,planId:'basic',autoRenew:true,status:'pending'}]}},
 {label:'Прежний тариф и ожидающий заказ',tier:'basic',sub:{...original,pendingSubscriptions:[{id:pendingId,planId:'premium',autoRenew:true,status:'pending'}]}},
 {label:'Нет подтверждённого доступа',tier:null,sub:original},
 {label:'Срок завершён, автопродление включено',tier:'free',sub:{...original,accessUntil:'2026-12-04T05:36:32.338308Z',nextChargeAt:'2026-12-04T05:36:32.338308Z'}},
] as {label:string;tier:'free'|'basic'|'premium'|null;sub:SubscriptionState}[];
const storage={getItem:()=>null,setItem:()=>{},removeItem:()=>{}};
function Fixture(){
 const {theme,setTheme}=useTheme();const [index,setIndex]=useState(0),[out,setOut]=useState(''),[product,setProduct]=useState<BillingProduct|null>(null);const sample=cases[index];
 const api={subscription:async()=>sample.sub,cancel:async()=>{setOut('FAKE cancel only');return true;},status:async()=>{throw Error('No payments');},create:async()=>{throw Error('No payments');}};
 return <main className={`${theme.bg} ${theme.textPrimary} min-h-screen p-4`}><nav className="flex flex-wrap gap-2">{cases.map((c,i)=><button className="rounded border p-2" key={c.label} onClick={()=>{setIndex(i);setOut('');setProduct(null);}}>{c.label}</button>)}{(['deep','light','mist'] as const).map(t=><button key={t} onClick={()=>setTheme(t)}>{t}</button>)}</nav><div className="mx-auto mt-5 max-w-lg"><p>Текущий тариф: {sample.tier??'не проверен'}</p><BillingPaymentPanel key={index} api={api} storage={storage} enabled productId={product} onSelectProduct={setProduct} userId={id} currentTier={sample.tier} purchasedAccessUntil={sample.tier==='basic'?term:sample.sub.accessUntil} onClose={()=>setProduct(null)} onCheckout={async()=>{throw Error('No checkout');}} onConversations={()=>{}} onRefreshPlan={async()=>{}}/>{!product&&<><section className={`mt-4 rounded-xl border p-5 ${theme.border}`}><p>{sample.tier==='free'?'Знакомство':sample.tier==='premium'?'Стэйси тебя знает':'Стэйси тебя помнит'} — Ваш тариф</p></section><CurrentTariffTerms current={sample.tier!==null}/></>}<p>{out}</p></div></main>;
}
createRoot(document.getElementById('root')!).render(<ThemeProvider><Fixture/></ThemeProvider>);
