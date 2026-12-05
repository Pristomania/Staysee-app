import type {BillingCheckout} from './billingClient';
import type {BillingStorage} from './billingAttempt';
import type {LivePaymentStatus} from './livePaymentStatus';
export const CHECKOUT_CHECKING_TEXT='Проверяем оплату. Если деньги списаны, не оплачивайте повторно. Если статус не обновится в течение 20 минут, напишите в поддержку — поможем разобраться.';
export type RecoveryOrder={orderId:string;productId:'basic'|'premium'|'pack100'|'voice60';productName:string;amountKopecks:number;invoiceId:string;expiresAt:string;addVoice:boolean;disposition:'resumable'|'checking'|'closed'|'applied'|'paid_unfulfilled'};
export type RecoveredCheckout={order:RecoveryOrder;checkout:BillingCheckout};
export type BillingRecoveryApi={recoveries:(signal:AbortSignal,orderId?:string)=>Promise<RecoveryOrder[]>;resumeCheckout:(id:string,signal:AbortSignal)=>Promise<RecoveredCheckout>;status:(id:string,signal:AbortSignal)=>Promise<LivePaymentStatus>};
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v);
const obj=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const exact=(v:Record<string,unknown>,keys:string[])=>Object.keys(v).sort().join(',')===[...keys].sort().join(',');
const bad=():never=>{throw Error('invalid_recovered_checkout');};
const invoice=(v:unknown):v is string=>typeof v==='string'&&/^[1-9]\d{0,15}$/.test(v)&&BigInt(v)<=BigInt(Number.MAX_SAFE_INTEGER);
const clean=(v:unknown,max:number):v is string=>typeof v==='string'&&!!v.trim()&&v.length<=max&&!/[\x00-\x1f\x7f-\x9f]/.test(v); // eslint-disable-line no-control-regex
export function parseRecoveryOrder(raw:unknown):RecoveryOrder{
 if(!obj(raw)||!exact(raw,['orderId','productId','productName','amountKopecks','invoiceId','expiresAt','addVoice','disposition'])
  ||!uuid(raw.orderId)||!invoice(raw.invoiceId)||!['basic','premium','pack100','voice60'].includes(String(raw.productId))
  ||!clean(raw.productName,160)||typeof raw.amountKopecks!=='number'||!Number.isSafeInteger(raw.amountKopecks)||raw.amountKopecks<=0||raw.amountKopecks>1_000_000_000
  ||typeof raw.expiresAt!=='string'||!Number.isFinite(Date.parse(raw.expiresAt))||typeof raw.addVoice!=='boolean'
  ||raw.addVoice&&!['basic','premium'].includes(String(raw.productId))||!['resumable','checking','closed','applied','paid_unfulfilled'].includes(String(raw.disposition)))return bad();
 return raw as unknown as RecoveryOrder;
}
/** Price comes from the authenticated immutable order, never today's catalog. */
export function parseRecoveredCheckout(raw:unknown):RecoveredCheckout{
 if(!obj(raw)||!exact(raw,['order','checkout']))return bad();
 const order=parseRecoveryOrder(raw.order),c=raw.checkout;
 if(order.disposition!=='resumable'||!obj(c)||!exact(c,['action','method','fields'])||c.action!=='https://auth.robokassa.ru/Merchant/Index.aspx'||c.method!=='POST'||!obj(c.fields))return bad();
 const f=c.fields,plan=order.productId==='basic'||order.productId==='premium';
 const keys=['MerchantLogin','InvoiceID','OutSum','Description','Receipt','Email','Culture','Encoding','Shp_mode','Shp_shop','SignatureValue','ExpirationDate','SuccessUrl2','SuccessUrl2Method','FailUrl2','FailUrl2Method',...(plan?['Recurring']:[])];
 if(!exact(f,keys)||keys.some(k=>typeof f[k]!=='string'||String(f[k]).length>16000)||f.MerchantLogin!=='StaySee_AI'||f.Shp_shop!=='StaySee_AI'||f.Shp_mode!=='live'
  ||f.Culture!=='ru'||f.Encoding!=='utf-8'||f.InvoiceID!==order.invoiceId||f.OutSum!==(order.amountKopecks/100).toFixed(2)||f.Description!==order.productName
  ||!clean(f.Email,254)||!/^\S+@[^\s@]+\.[^\s@]+$/.test(String(f.Email))||!/^[a-f0-9]{64}$/i.test(String(f.SignatureValue))
  ||f.ExpirationDate!==new Date(order.expiresAt).toISOString()||(plan&&f.Recurring!=='true')
  ||!['https://staysee.ru/','https://app.stayseeai.online/'].includes(String(f.SuccessUrl2))||f.FailUrl2!==f.SuccessUrl2||f.SuccessUrl2Method!=='GET'||f.FailUrl2Method!=='GET')return bad();
 try{
  const receipt:unknown=JSON.parse(decodeURIComponent(String(f.Receipt)));
  if(!obj(receipt)||!exact(receipt,['sno','items'])||receipt.sno!=='usn_income'||!Array.isArray(receipt.items)||receipt.items.length!==(order.addVoice?2:1))return bad();
  let total=0;
  for(const [index,item] of receipt.items.entries()){
   if(!obj(item)||!exact(item,['name','quantity','sum','payment_method','payment_object','tax'])||!clean(item.name,160)||(index===0&&item.name!==order.productName)
    ||item.quantity!==1||typeof item.sum!=='number'||!Number.isFinite(item.sum)||item.sum<=0||item.sum>10_000_000||Math.abs(item.sum*100-Math.round(item.sum*100))>0.000001
    ||item.payment_method!=='full_payment'||item.payment_object!=='service'||item.tax!=='none')return bad();
   total+=Math.round(item.sum*100);
  }
  if(total!==order.amountKopecks)return bad();
 }catch{return bad();}
 return {order,checkout:{action:c.action,method:'POST',fields:Object.fromEntries(keys.map(k=>[k,String(f[k])]))}};
}
export const BILLING_SUPPORT_EMAIL='staysee_ai@mail.ru';
export const billingSupportHref=(id?:string)=>'mailto:'+BILLING_SUPPORT_EMAIL+'?subject='+encodeURIComponent('Проверка оплаты StaySee'+(uuid(id)?' — заказ '+id:''));
const referenceKey=(user:string)=>'staysee:billing-recovery:'+user;
export function saveRecoveryReference(storage:BillingStorage,user:string,order:Pick<RecoveryOrder,'orderId'|'invoiceId'>){
 if(!uuid(user)||!uuid(order.orderId)||!invoice(order.invoiceId))return bad();
 storage.setItem(referenceKey(user),JSON.stringify({orderId:order.orderId,invoiceId:order.invoiceId}));
}
export function readRecoveryReference(storage:BillingStorage,user:string):{orderId:string;invoiceId:string}|null{
 try{if(!uuid(user))return null;const text=storage.getItem(referenceKey(user));if(!text||text.length>256)return null;const v:unknown=JSON.parse(text);return obj(v)&&exact(v,['orderId','invoiceId'])&&uuid(v.orderId)&&invoice(v.invoiceId)?{orderId:v.orderId,invoiceId:v.invoiceId}:null;}catch{return null;}
}
export function clearRecoveryReference(storage:BillingStorage,user:string){if(uuid(user))storage.removeItem(referenceKey(user));}
export function recoveryLinkOrder(search:string):string|null{const q=new URLSearchParams(search),ids=q.getAll('billing_order');return ids.length===1&&uuid(ids[0])?ids[0]:null;}
