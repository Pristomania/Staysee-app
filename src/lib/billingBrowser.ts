import {markLeavingForPayment} from './bootScreen';
import {supabase} from './supabase';
import {resolveSupabasePublicConfig} from './supabaseEnv';
import {createBillingApi,validateBillingCheckout,type BillingCart,type BillingCheckout} from './billingClient';
import {createLivePaymentStatusApi} from './livePaymentStatus';
import {PAYMENT_AVAILABLE} from './payments';
import type {BillingStorage} from './billingAttempt';
import {createReferralApi} from './referralClient';
import {parseRecoveredCheckout,saveRecoveryReference,type RecoveredCheckout} from './billingRecovery';
export const REFERRALS_AVAILABLE=import.meta.env.VITE_STAYSEE_REFERRALS_ENABLED==='1';
const session=async()=>{
 const {data,error}=await supabase.auth.getSession();
 return error||!data.session?null:{userId:data.session.user.id,token:data.session.access_token};
};
export const billingStorage:BillingStorage={getItem:k=>window.sessionStorage.getItem(k),setItem:(k,v)=>window.sessionStorage.setItem(k,v),removeItem:k=>window.sessionStorage.removeItem(k)};
export function browserReferralApi(userId:string){const {url,anonKey}=resolveSupabasePublicConfig();return createReferralApi({baseUrl:url,anonKey,userId,session});}
export function browserBillingApi(userId:string){
 const {url,anonKey}=resolveSupabasePublicConfig();
 const api=createBillingApi({baseUrl:url,anonKey,userId,session,enabled:PAYMENT_AVAILABLE});
 const readStatus=createLivePaymentStatusApi({baseUrl:url,anonKey,session});
 return {...api,status:(orderId:string,signal:AbortSignal)=>readStatus(userId,orderId,signal)};
}
/** Fixed provider POST only after a fresh owner check. This gate stays closed in preparation builds. */
export async function submitBillingCheckout(userId:string,cart:BillingCart,raw:BillingCheckout,signal:AbortSignal){
 if(!PAYMENT_AVAILABLE)throw Error('payments_disabled');
 return submitForm(userId,validateBillingCheckout(raw,cart),signal);
}
export async function submitRecoveredBillingCheckout(userId:string,raw:RecoveredCheckout,signal:AbortSignal){
 if(!PAYMENT_AVAILABLE)throw Error('payments_disabled');
 const result=parseRecoveredCheckout(raw);
 return submitForm(userId,result.checkout,signal,()=>saveRecoveryReference(billingStorage,userId,result.order));
}
async function submitForm(userId:string,checkout:BillingCheckout,signal:AbortSignal,beforeSubmit?:()=>void){
 let timer:ReturnType<typeof setTimeout>|undefined,cancel=()=>{};
 try{
  const current=await Promise.race([session(),new Promise<never>((_,reject)=>{cancel=()=>reject(Error('cancelled'));signal.addEventListener('abort',cancel,{once:true});timer=setTimeout(()=>reject(Error('timeout')),10000);})]);
  if(signal.aborted||!current||current.userId!==userId)throw Error('session_changed');
  beforeSubmit?.();
  const form=document.createElement('form');form.method='POST';form.action=checkout.action;form.acceptCharset='utf-8';form.hidden=true;
  for(const [name,value] of Object.entries(checkout.fields)){const input=document.createElement('input');input.type='hidden';input.name=name;input.value=value;form.append(input);}
  document.body.append(form);markLeavingForPayment();try{HTMLFormElement.prototype.submit.call(form);}finally{form.remove();}
 }finally{clearTimeout(timer);signal.removeEventListener('abort',cancel);}
}
