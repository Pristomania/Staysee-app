import React,{useMemo,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {ThemeProvider,useTheme} from '../../src/context/ThemeContext';
import {BillingPaymentPanel} from '../../src/components/payments/BillingPaymentPanel';
import {ReferralsSection} from '../../src/admin/sections/ReferralsSection';
import {AdminContext} from '../../src/admin/adminContext';
import type {BillingCart,BillingProduct,SubscriptionState} from '../../src/lib/billingClient';
import {quoteReferralPurchase} from '../../supabase/functions/_shared/referralPricing';
import '../../src/index.css';
const user='11111111-1111-4111-8111-111111111111',order='22222222-2222-4222-8222-222222222222';
let free=60000,reserved=0,welcome=false,fail=false,creates=0,autoRenew=true;
function Fixture(){
 const {theme,setTheme}=useTheme();const [product,setProduct]=useState<BillingProduct|null>('pack100'),[epoch,setEpoch]=useState(0),[out,setOut]=useState(''),[admin,setAdmin]=useState(false);
 const storage=useMemo(()=>{const m=new Map<string,string>();return {getItem:(k:string)=>m.get(k)??null,setItem:(k:string,v:string)=>{m.set(k,v);},removeItem:(k:string)=>{m.delete(k);}};},[epoch]);
 const referral=useMemo(()=>({
  wallet:async()=>{if(fail)throw Error('fixture error');return {enabled:true,code:'a'.repeat(32),availableKopecks:free,pendingKopecks:11827,reservedKopecks:reserved,invitationCount:1,welcomeEligible:welcome};},
  history:async()=>[{id:'a'.repeat(32),kind:'mature',availableDeltaKopecks:11827,pendingDeltaKopecks:-11827,reservedDeltaKopecks:0,createdAt:'2026-12-04T10:00:00Z'}],
  claim:async()=>{welcome=true;return true;},
  quote:async(cart:{productId:BillingProduct;addVoice:boolean},useBonuses:boolean)=>{if(fail)throw Error('fixture error');const gross={basic:249000,premium:490000,pack100:99000,voice60:39000}[cart.productId];return {id:order,productId:cart.productId,addVoice:false,...quoteReferralPurchase({grossKopecks:gross,availableBonusKopecks:free,welcomeEligible:welcome,useBonuses}),expiresAt:'2099-12-01T00:00:00Z',renewalPriceKopecks:['basic','premium'].includes(cart.productId)?gross:null};},
  renewal:async()=>({subscriptionId:order,priceKopecks:249000,priceRevision:1,reservedKopecks:reserved,payableKopecks:249000-reserved,selected:reserved>0,nextChargeAt:'2099-12-01T00:00:00Z',requiresReconsent:false}),
  reserveRenewal:async(_id:string,enabled:boolean,amount:number)=>{if(fail)throw Error('fixture error');if(enabled){free-=amount;reserved=amount;}else{free+=reserved;reserved=0;}setOut('Резерв: '+reserved);return true;},
 }),[epoch]);
 const api=useMemo(()=>({
  create:async(cart:BillingCart)=>{creates++;setOut(JSON.stringify({creates,useBonuses:cart.referral?.useBonuses,payableKopecks:cart.referral?.quote.payableKopecks}));throw Error('fixture blocks all bank navigation');},
  subscription:async():Promise<SubscriptionState>=>({id:order,planId:'basic',autoRenew,accessUntil:'2099-12-01T00:00:00Z',nextChargeAt:autoRenew?'2099-12-01T00:00:00Z':null,nextAmountRub:2490,status:autoRenew?'active':'cancelled',pendingSubscriptions:[]}),
  cancel:async()=>{autoRenew=false;free+=reserved;reserved=0;setOut('Отмена подтверждена');return true;},
  status:async()=>{throw Error('no real order');},
 }),[epoch]);
 const call=async<T,>(action:string,params?:Record<string,unknown>)=>{
  if(action==='referral_report')return {ok:true as const,data:{enabled:false,total:1,rows:[{user_id:user,email:'fixture@example.invalid',free_kopecks:60000,pending_kopecks:11827,reserved_kopecks:0,invitations:1}],operations:{maturedKopecks:60000,spentKopecks:0,restoredKopecks:0,reversedKopecks:0}} as T};
  setOut(JSON.stringify({action,params}));return {ok:true as const,data:{recorded:true} as T};
 };
 return <main className={`min-h-[100dvh] px-4 py-6 ${theme.bg} ${theme.textPrimary}`}><div className="mx-auto max-w-xl">
  <p className="mb-4 text-sm">Локальная проверка · вымышленные данные · банк и база не используются</p>
  <nav className="mb-5 flex flex-wrap gap-3 text-sm">{([['basic','Тариф'],['pack100','Сообщения'],['voice60','Минуты'],[null,'Кабинет']] as const).map(([id,title])=><button key={title} onClick={()=>{setAdmin(false);setProduct(id);setEpoch(e=>e+1);}}>{title}</button>)}
   <button onClick={()=>{welcome=!welcome;setEpoch(e=>e+1);}}>Новый друг</button><button onClick={()=>{fail=!fail;setEpoch(e=>e+1);}}>Ошибка API</button><button onClick={()=>{free=0;reserved=0;welcome=false;setEpoch(e=>e+1);}}>Пустой баланс</button><button onClick={()=>setAdmin(true)}>Админка</button>{(['deep','light','mist'] as const).map(t=><button key={t} onClick={()=>setTheme(t)}>{t}</button>)}
  </nav>
  {admin?<div className="bg-neutral-50 p-3 text-neutral-900"><AdminContext.Provider value={{call,labels:[]}}><ReferralsSection/></AdminContext.Provider></div>:<BillingPaymentPanel key={epoch} userId={user} api={api} referralApi={referral} storage={storage} enabled productId={product} currentTier="basic" onClose={()=>setProduct(null)} onCheckout={async()=>{throw Error('no bank');}} onConversations={()=>setOut('К беседам')} onRefreshPlan={async()=>{}}/>}
  <output id="out" className="mt-5 block break-all text-xs">{out}</output>
 </div></main>;
}
createRoot(document.getElementById('root')!).render(<React.StrictMode><ThemeProvider><Fixture/></ThemeProvider></React.StrictMode>);
