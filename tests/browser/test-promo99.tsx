import React,{useMemo,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {ThemeProvider,useTheme} from '../../src/context/ThemeContext';
import {ReferralCheckout,type ReferralApi} from '../../src/components/payments/ReferralBonusChoice';
import {SubscriptionCheckoutCard} from '../../src/components/payments/SubscriptionApprovalCards';
import {BillingPackCard} from '../../src/components/payments/BillingPackCard';
import {parseReferralQuote} from '../../src/lib/referralParsing';
import type {BillingProduct} from '../../src/lib/billingClient';
import '../../src/index.css';
function Fixture(){
 const {theme}=useTheme();const [product,setProduct]=useState<BillingProduct>('basic'),[result,setResult]=useState('');
 const api=useMemo(()=>({
  wallet:async()=>({enabled:true,code:null,availableKopecks:60000,pendingKopecks:0,reservedKopecks:0,invitationCount:0,welcomeEligible:false,testPromoAvailable:true}),
  notices:async()=>[],dismissNotice:async()=>true,history:async()=>[],claim:async()=>true,
  quote:async(cart:{productId:BillingProduct;addVoice:boolean},use:boolean,_signal:AbortSignal,code?:string)=>{
   if(code&&code!=='FICTIONAL-TEST99')throw Error('wrong fixture code');
   const gross={basic:249000,premium:490000,pack100:99000,voice60:39000}[cart.productId],plan=['basic','premium'].includes(cart.productId),discount=code?gross*99/100:use?Math.min(60000,gross*30/100):0;
   return parseReferralQuote({id:crypto.randomUUID(),productId:cart.productId,addVoice:false,grossKopecks:gross,welcomeDiscountKopecks:0,bonusDiscountKopecks:code?0:discount,payableKopecks:gross-discount,expiresAt:'2099-12-01T00:00:00Z',renewalPriceKopecks:plan?(code?gross-discount:gross):null,...(code?{promoDiscountKopecks:discount,testRenewalMinutes:plan?10:0,testRecurringText:plan?'Тестовая подписка: первый платёж '+((gross-discount)/100).toFixed(2)+' ₽. Разрешаю одно автоматическое списание той же суммы через 10 минут. Затем автопродление отключается.':''}:{})});
  },
  renewal:async()=>{throw Error('not used');},reserveRenewal:async()=>true,
 }) as ReferralApi,[]);
 return <main className={`min-h-screen p-4 ${theme.bg} ${theme.textPrimary}`}><div className="mx-auto max-w-xl">
  <p>Локальная проверка. Вымышленные данные. Банка и рабочей базы нет.</p><p>Код для макета: FICTIONAL-TEST99</p>
  <nav className="my-4 flex flex-wrap gap-4">{(['basic','premium','pack100','voice60'] as const).map(p=><button key={p} onClick={()=>{setResult('');setProduct(p);}}>{p}</button>)}</nav>
  <ReferralCheckout key={product} api={api} productId={product}>{(q,ready,_use,control)=>product==='basic'||product==='premium'?<SubscriptionCheckoutCard key={q?.id??'loading'} planId={product} paymentEnabled={ready} payableKopecks={q?.payableKopecks} originalKopecks={q?.grossKopecks} bonusControl={control} testPromo={q?.promoDiscountKopecks!==undefined?{recurringText:q.testRecurringText!,renewalMinutes:q.testRenewalMinutes!,renewalPriceKopecks:q.renewalPriceKopecks!}:undefined} onConfirm={async v=>{setResult('Локальная проверка: '+q?.payableKopecks+' копеек; '+v.recurringText);}}/>:<BillingPackCard key={q?.id??'loading'} productId={product} enabled={ready} payableKopecks={q?.payableKopecks} originalKopecks={q?.grossKopecks} bonusControl={control} onConfirm={async()=>{setResult('Локальная проверка: '+q?.payableKopecks+' копеек');}}/>}</ReferralCheckout>
  <output className="mt-4 block" aria-label="Результат локальной проверки">{result}</output>
 </div></main>;
}
createRoot(document.getElementById('root')!).render(<ThemeProvider><Fixture/></ThemeProvider>);
