/* eslint-disable react-refresh/only-export-components -- Local fixture only, no API or authentication. */
import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import {ThemeProvider,useTheme} from '../../src/context/ThemeContext';
import {SubscriptionCheckoutCard,SubscriptionManageCard} from '../../src/components/payments/SubscriptionApprovalCards';
import '../../src/index.css';
let mode='success';let release:(()=>void)|null=null;
const calls:unknown[]=[];
async function wait(){if(mode==='fail')throw Error('fixture rejection');if(mode==='pending')await new Promise<void>(resolve=>{release=resolve;});}
function Fixture(){
 const {theme,setTheme}=useTheme();
 const [plan,setPlan]=useState<'basic'|'premium'>('basic'),[view,setView]=useState('checkout'),[cancelCalls,setCancelCalls]=useState(0),[out,setOut]=useState('');
 return <main className={`min-h-[100dvh] px-4 py-6 ${theme.bg} ${theme.textPrimary}`}><div className="mx-auto max-w-xl">
  <p data-preview-label className={`mb-4 text-sm ${theme.textSecondary}`}>Предрелизный стенд · вымышленные данные · деньги не списываются</p><p className="mb-5 text-lg">StaySee AI</p>
  {view==='checkout'?<SubscriptionCheckoutCard planId={plan} paymentEnabled onConfirm={async (acceptance:unknown)=>{calls.push(acceptance);setOut(JSON.stringify(calls));await wait();}}/>:
   <SubscriptionManageCard currentTier={plan} purchasedAccessUntil="2026-12-31T12:00:00Z" subscription={{id:'fictional-subscription',planId:plan,autoRenew:true,accessUntil:'2026-12-31T12:00:00Z',nextChargeAt:'2026-12-31T12:00:00Z',nextAmountRub:plan==='basic'?2490:4900}} onDisable={async()=>{setCancelCalls(x=>x+1);await wait();return mode!=='negative';}}/>}
 </div><aside id="tools" className={`mx-auto mt-8 max-w-xl space-x-2 border-t pt-4 text-sm ${theme.border}`}>
  <p>Локальная проверка</p><button id="checkout-tab" onClick={()=>setView('checkout')}>Оформление</button><button id="manage-tab" onClick={()=>setView('manage')}>Управление</button>
  <button id="basic" onClick={()=>setPlan('basic')}>Помнит</button><button id="premium" onClick={()=>setPlan('premium')}>Знает</button>
  {(['deep','light','mist'] as const).map((name,i)=><button key={name} onClick={()=>setTheme(name)}>{['Тёмная','Светлая','Туман'][i]}</button>)}
  {['fail','pending','negative','success'].map(name=><button key={name} id={`mode-${name}`} onClick={()=>{mode=name;}}>{name}</button>)}
  <button id="resolve" onClick={()=>release?.()}>Завершить задержку</button><output id="checkout-calls">{calls.length}</output><output id="cancel-calls">{cancelCalls}</output><pre id="acceptance">{out}</pre>
 </aside></main>;
}
createRoot(document.getElementById('root')!).render(<ThemeProvider><Fixture/></ThemeProvider>);
