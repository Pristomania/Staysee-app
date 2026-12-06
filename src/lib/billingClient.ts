import {PACK,PLANS,VOICE_PACK} from './plans';
import {parseReferralQuote} from './referralParsing';
import type {ReferralQuote} from './referralTypes';
import {parseRecoveryOrder,parseRecoveredCheckout} from './billingRecovery';

export type BillingProduct='basic'|'premium'|'pack100'|'voice60';
export type BillingCart={productId:BillingProduct;addVoice:boolean;offerHash:string;recurringText:string;fiscalText:string;referral?:{quote:ReferralQuote;useBonuses:boolean;rules?:{version:string;sha256:string}}};
export type BillingCheckout={action:string;method:'POST';fields:Record<string,string>};
export type BillingCreated={orderId:string;checkout:BillingCheckout};
export type BillingSession={userId:string;token:string}|null;
/** Internal signal: retry only an authenticated read, never a financial write. */
class ReadSessionRefreshed extends Error{constructor(){super('session_changed');}}
export type SubscriptionState={id:string;planId:'basic'|'premium';autoRenew:boolean;accessUntil:string|null;nextChargeAt:string|null;nextAmountRub:number;testRenewalMinutes?:0|10;status:'pending'|'active'|'cancelled'|'replaced'|'failed';pendingSubscriptions:{id:string;planId:'basic'|'premium';autoRenew:boolean;status:'pending'}[]};
export const isBillingUuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v);
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const exact=(v:Record<string,unknown>,keys:string[])=>Object.keys(v).sort().join(',')===[...keys].sort().join(',');
const bad=():never=>{throw Error('invalid_response');};
const date=(v:unknown)=>typeof v==='string'&&Number.isFinite(Date.parse(v));
const plan=(v:unknown)=>v==='basic'||v==='premium';
export const isBillingPlan=(v:BillingProduct):v is 'basic'|'premium'=>plan(v);
export function billingProductAvailable(product:BillingProduct,tier:'free'|'basic'|'premium'|null):boolean{
 if(tier===null)return false;
 if(product==='voice60')return tier!=='free';
 return product==='pack100'||product==='basic'&&tier==='free'||product==='premium'&&tier!=='premium';
}
export function validBillingCart(v:unknown):v is BillingCart{
 if(!object(v)||!exact(v,['productId','addVoice','offerHash','recurringText','fiscalText',...('referral' in v?['referral']:[])])||!['basic','premium','pack100','voice60'].includes(String(v.productId))||typeof v.addVoice!=='boolean'||typeof v.offerHash!=='string'||!/^[a-f0-9]{64}$/.test(v.offerHash)||typeof v.recurringText!=='string'||v.recurringText.length>4096||typeof v.fiscalText!=='string'||!v.fiscalText.trim()||v.fiscalText.length>4096)return false;
 if('referral' in v){
  const r=v.referral;if(!object(r)||!exact(r,['quote','useBonuses',...('rules'in r?['rules']:[])])||typeof r.useBonuses!=='boolean')return false;
  if('rules'in r&&(!object(r.rules)||!exact(r.rules,['version','sha256'])||typeof r.rules.version!=='string'||r.rules.version.length>20||!/^\d+\.\d+$/.test(r.rules.version)||typeof r.rules.sha256!=='string'||!/^[a-f0-9]{64}$/.test(r.rules.sha256)))return false;
  try{const q=parseReferralQuote(r.quote),c=v as unknown as BillingCart;
   if(q.productId!==v.productId||q.addVoice!==v.addVoice||q.grossKopecks!==Math.round(billingAmount(c)*100)||(!r.useBonuses&&q.bonusDiscountKopecks!==0)||(r.useBonuses&&q.welcomeDiscountKopecks!==0)
    ||isBillingPlan(c.productId)&&q.renewalPriceKopecks!==(q.promoDiscountKopecks!==undefined?q.payableKopecks:PLANS[c.productId].priceRub*100)
    ||q.promoDiscountKopecks!==undefined&&(r.useBonuses||v.recurringText!==q.testRecurringText))return false;
  }catch{return false;}
 }
 return plan(v.productId)?!!v.recurringText.trim():v.recurringText===''&&v.addVoice===false;
}
export function billingAmount(cart:BillingCart):number{
 return (isBillingPlan(cart.productId)?PLANS[cart.productId].priceRub:cart.productId==='pack100'?PACK.priceRub:VOICE_PACK.priceRub)+(cart.addVoice?VOICE_PACK.priceRub:0);
}
/** Fixed initial live checkout only; this parser never grants access or accepts a renewal form. */
export function validateBillingCheckout(raw:unknown,cart:BillingCart):BillingCheckout{
 if(!validBillingCart(cart)||!object(raw)||!exact(raw,['action','method','fields'])||raw.action!=='https://auth.robokassa.ru/Merchant/Index.aspx'||raw.method!=='POST'||!object(raw.fields))return bad();
 const f=raw.fields,isPlan=isBillingPlan(cart.productId);
 const returnKeys=['SuccessUrl2','SuccessUrl2Method','FailUrl2','FailUrl2Method'];
 const hasReturn=returnKeys.some(k=>k in f);
 const keys=['MerchantLogin','InvoiceID','OutSum','Description','Receipt','Email','Culture','Encoding','Shp_mode','Shp_shop','SignatureValue','ExpirationDate',...(isPlan?['Recurring']:[]),...(hasReturn?returnKeys:[])];
 if(hasReturn&&(!['https://staysee.ru/','https://app.stayseeai.online/'].includes(String(f.SuccessUrl2))||f.FailUrl2!==f.SuccessUrl2||f.SuccessUrl2Method!=='GET'||f.FailUrl2Method!=='GET'))return bad();
 const payable=cart.referral?cart.referral.quote.payableKopecks/100:billingAmount(cart);
 if(!exact(f,keys)||keys.some(k=>typeof f[k]!=='string'||(f[k] as string).length>16000)||f.MerchantLogin!=='StaySee_AI'||f.Shp_shop!=='StaySee_AI'||f.Shp_mode!=='live'||f.Culture!=='ru'||f.Encoding!=='utf-8'||(isPlan&&f.Recurring!=='true')||!/^[1-9]\d{0,15}$/.test(String(f.InvoiceID))||BigInt(String(f.InvoiceID))>BigInt(Number.MAX_SAFE_INTEGER)||f.OutSum!==payable.toFixed(2)||!date(f.ExpirationDate)||Date.parse(f.ExpirationDate as string)<=Date.now()||!/^[a-f0-9]{64}$/i.test(String(f.SignatureValue))||!/^\S+@[^\s@]+\.[^\s@]+$/.test(String(f.Email))||!String(f.Description).trim()||String(f.Description).length>160)return bad();
 try{
  const receipt:unknown=JSON.parse(decodeURIComponent(f.Receipt as string));
  if(!object(receipt)||!exact(receipt,['sno','items'])||receipt.sno!=='usn_income'||!Array.isArray(receipt.items)||receipt.items.length!==(cart.addVoice?2:1))return bad();
  receipt.items.forEach((item:unknown,index:number)=>{
   const baseGross=Math.round((billingAmount(cart)-(cart.addVoice?VOICE_PACK.priceRub:0))*100);
   const q=cart.referral?.quote;
   const baseNet=q?baseGross-Number(BigInt(q.welcomeDiscountKopecks+q.bonusDiscountKopecks+(q.promoDiscountKopecks??0))*BigInt(baseGross)/BigInt(q.grossKopecks)):baseGross;
   const amount=q?(index===0?baseNet:q.payableKopecks-baseNet)/100:index===0?baseGross/100:VOICE_PACK.priceRub;
   // Reject control characters in fiscal item names, including ASCII C0.
   // eslint-disable-next-line no-control-regex
   if(!object(item)||!exact(item,['name','quantity','sum','payment_method','payment_object','tax'])||typeof item.name!=='string'||!item.name.trim()||/[\u0000-\u001f\u007f-\u009f]/.test(item.name)||item.name.length>160||(index===0&&item.name!==f.Description)||item.quantity!==1||item.sum!==amount||item.payment_method!=='full_payment'||item.payment_object!=='service'||item.tax!=='none')bad();
  });
 }catch{return bad();}
 return {action:raw.action,method:'POST',fields:Object.fromEntries(keys.map(k=>[k,f[k] as string]))};
}
export function parseSubscription(raw:unknown):SubscriptionState|null{
 if(raw===null)return null;
 const promo=object(raw)&&'testRenewalMinutes'in raw;
 if(!object(raw)||!exact(raw,['id','planId','autoRenew','accessUntil','nextChargeAt','nextAmountRub','status','pendingSubscriptions',...(promo?['testRenewalMinutes']:[])])||!isBillingUuid(raw.id)||!plan(raw.planId)||typeof raw.autoRenew!=='boolean'||!(raw.accessUntil===null||date(raw.accessUntil))||!(raw.nextChargeAt===null||date(raw.nextChargeAt))||typeof raw.nextAmountRub!=='number'||(promo?(![0,10].includes(raw.testRenewalMinutes as number)||raw.nextAmountRub!==Math.round(raw.nextAmountRub*100)/100||raw.nextAmountRub>10000000):!Number.isSafeInteger(raw.nextAmountRub))||raw.nextAmountRub<=0||!['pending','active','cancelled','replaced','failed'].includes(String(raw.status))||!Array.isArray(raw.pendingSubscriptions)||raw.pendingSubscriptions.length>20)return bad();
 if(['cancelled','replaced','failed'].includes(String(raw.status))&&raw.autoRenew)return bad();
 if((raw.status==='active'&&raw.accessUntil===null)||(raw.status==='pending'&&raw.accessUntil!==null)||(!raw.autoRenew&&raw.nextChargeAt!==null)||(raw.status==='active'&&raw.autoRenew&&raw.nextChargeAt===null))return bad();
 const seen=new Set<string>();
 for(const p of raw.pendingSubscriptions){if(!object(p)||!exact(p,['id','planId','autoRenew','status'])||!isBillingUuid(p.id)||!plan(p.planId)||typeof p.autoRenew!=='boolean'||p.status!=='pending'||seen.has(p.id))return bad();seen.add(p.id);}
 return raw as unknown as SubscriptionState;
}
export class BillingClientError extends Error{constructor(message:string,readonly orderId?:string){super(message);}}
/** Only explicit SQL refusals checked after lookup of an existing idempotency key and before insertion. */
export class BillingPrecreationError extends Error{constructor(code:'checkout_pending'|'test_promo_unavailable'|'terms_not_effective'|'consent_mismatch'|'monthly_plan_not_purchasable'|'referral_quote_invalid'|'referral_quote_changed'|'referral_first_order_pending'|'referral_client_update_required'|'referrals_disabled'|'referral_rules_not_ready'){super(code);}}
export function createBillingApi(options:{baseUrl:string;anonKey:string;userId:string;session:()=>Promise<BillingSession>;enabled:boolean;fetch?:typeof fetch;timeoutMs?:number}){
 const base=new URL(options.baseUrl);if(base.protocol!=='https:'||base.username||base.password||base.search||base.hash||!isBillingUuid(options.userId))throw Error('invalid_api_config');
 const fetcher=options.fetch??fetch;
 const request=async(route:string,method:'GET'|'POST',body:unknown,signal:AbortSignal,timeoutMs=options.timeoutMs??15000):Promise<unknown>=>{
  const abort=new AbortController();let timer:ReturnType<typeof setTimeout>|undefined;let cancel=()=>{};
  const deadline=new Promise<never>((_,reject)=>{cancel=()=>{abort.abort();reject(Error('cancelled'));};signal.addEventListener('abort',cancel,{once:true});timer=setTimeout(()=>{abort.abort();reject(Error('timeout'));},timeoutMs);});
  const work=async()=>{
   if(signal.aborted)throw Error('cancelled');
   const before=await options.session();abort.signal.throwIfAborted();
   if(!before||before.userId!==options.userId||!before.token.trim())throw Error('session_changed');
   const version2=route==='robokassa-live-create'&&object(body)&&'quoteId' in body;
   const res=await fetcher(base.href.replace(/\/$/,'')+'/functions/v1/'+route,{method,signal:abort.signal,cache:'no-store',credentials:'omit',redirect:'error',headers:{apikey:options.anonKey,Authorization:'Bearer '+before.token,'Content-Type':'application/json',...(route==='robokassa-live-create'?{'x-staysee-return-version':'1'}:{}),...(version2?{'x-staysee-billing-version':'2'}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});
   const reader=res.body?.getReader();if(!reader)return bad();
   let size=0;const chunks:Uint8Array[]=[];
   try{for(;;){abort.signal.throwIfAborted();const part=await reader.read();if(part.done)break;size+=part.value.byteLength;if(size>32768){await reader.cancel();return bad();}chunks.push(part.value);}}finally{reader.releaseLock();}
   const bytes=new Uint8Array(size);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.length;}
   const value:unknown=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
   const after=await options.session();abort.signal.throwIfAborted();if(!after||after.userId!==options.userId||!after.token.trim())throw Error('session_changed');
   if(after.token!==before.token){
    if(route==='robokassa-subscription'&&method==='GET'&&res.ok)throw new ReadSessionRefreshed();
    throw Error('session_changed');
   }
   if(!res.ok){const code=object(value)?value.error:null;
    if(route==='robokassa-live-create'&&res.status===409&&['checkout_not_resumable','expired_order'].includes(String(code))&&object(value)&&exact(value,['error','orderId'])&&isBillingUuid(value.orderId))throw new BillingClientError(String(code),value.orderId);
    if(route==='robokassa-live-create'&&res.status===409&&(code==='checkout_pending'||code==='test_promo_unavailable'||code==='terms_not_effective'||code==='consent_mismatch'||code==='monthly_plan_not_purchasable'||code==='referral_quote_invalid'||code==='referral_quote_changed'||code==='referral_first_order_pending'||code==='referral_client_update_required'||code==='referrals_disabled'||code==='referral_rules_not_ready'))throw new BillingPrecreationError(code);
    throw Error(typeof code==='string'&&['payments_disabled','terms_not_effective','consent_mismatch','monthly_plan_not_purchasable','monthly_order_pending','voice_pack_needs_plan','renewal_not_resolved','too_many_orders','subscription_not_found','authentication_required'].includes(code)?code:'billing_unavailable');}
   return value;
  };
  try{return await Promise.race([work(),deadline]);}finally{clearTimeout(timer);signal.removeEventListener('abort',cancel);abort.abort();}
 };
 return {
  async recoveries(signal:AbortSignal,orderId?:string){
   if(orderId!==undefined&&!isBillingUuid(orderId))return bad();
   const raw=await request('robokassa-subscription','POST',{operation:'list-checkouts',...(orderId?{orderId}:{})},signal);
   if(!object(raw)||!exact(raw,['orders'])||!Array.isArray(raw.orders)||raw.orders.length>20)return bad();
   const orders=raw.orders.map(parseRecoveryOrder);if(new Set(orders.map(o=>o.orderId)).size!==orders.length)return bad();return orders;
  },
  async resumeCheckout(orderId:string,signal:AbortSignal){
   if(!options.enabled||!isBillingUuid(orderId))throw Error('payments_disabled');
   const raw=await request('robokassa-subscription','POST',{operation:'resume-checkout',orderId},signal);
   const result=parseRecoveredCheckout(raw);if(result.order.orderId!==orderId)return bad();return result;
  },
  async create(cart:BillingCart,key:string,signal:AbortSignal):Promise<BillingCreated>{
   if(!options.enabled)throw Error('payments_disabled');
   if(!validBillingCart(cart)||!isBillingUuid(key))throw Error('invalid_cart');
   const {referral,...plain}=cart;
   const raw=await request('robokassa-live-create','POST',{...plain,idempotencyKey:key,...(referral?{quoteId:referral.quote.id,useBonuses:referral.useBonuses,...(referral.rules?{referralRulesVersion:referral.rules.version,referralRulesHash:referral.rules.sha256}:{})}:{})},signal);
   if(!object(raw)||!exact(raw,['orderId','checkout',...(referral?['pricing']:[])])||!isBillingUuid(raw.orderId))return bad();
   if(referral){const pricing=parseReferralQuote(raw.pricing);if(Object.keys(pricing).some(k=>pricing[k as keyof ReferralQuote]!==referral.quote[k as keyof ReferralQuote]))throw new BillingClientError('checkout_not_confirmed',raw.orderId);}
   try{return {orderId:raw.orderId,checkout:validateBillingCheckout(raw.checkout,cart)};}catch{throw new BillingClientError('checkout_not_confirmed',raw.orderId);}
  },
  async subscription(signal:AbortSignal){
   const started=Date.now();
   try{return parseSubscription(await request('robokassa-subscription','GET',undefined,signal));}
   catch(error){
    if(!(error instanceof ReadSessionRefreshed)||signal.aborted)throw error;
    const remaining=(options.timeoutMs??15000)-(Date.now()-started);if(remaining<=0)throw Error('timeout');
    return parseSubscription(await request('robokassa-subscription','GET',undefined,signal,remaining));
   }
  },
  async cancel(id:string,signal:AbortSignal){
   if(!isBillingUuid(id))return bad();const raw=await request('robokassa-subscription','POST',{subscriptionId:id},signal);
   if(!object(raw)||!exact(raw,['id','autoRenew'])||raw.id!==id||raw.autoRenew!==false)return bad();return true;
  },
 };
}
