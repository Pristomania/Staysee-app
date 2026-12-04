import {BillingClientError,BillingPrecreationError,isBillingUuid,validBillingCart,type BillingCart,type BillingCheckout,type BillingCreated} from './billingClient';
import type {LivePaymentStatus} from './livePaymentStatus';
import {readRecoveryReference,recoveryLinkOrder} from './billingRecovery';
export type BillingStorage=Pick<Storage,'getItem'|'setItem'|'removeItem'>;
export type BillingAttempt={cart:BillingCart;idempotencyKey:string;orderId?:string;invoiceId?:string};
export type BillingAttemptState={phase:'loading'|'ready'|'creating'|'pending'|'result'|'error';attempt?:BillingAttempt;result?:LivePaymentStatus;error?:string};
export type BillingOrderApi={create:(cart:BillingCart,key:string,signal:AbortSignal)=>Promise<BillingCreated>;status:(id:string,signal:AbortSignal)=>Promise<LivePaymentStatus>};
const storageKey=(id:string)=>'staysee:billing:'+id;
export function readBillingAttempt(userId:string,storage:BillingStorage):BillingAttempt|null{
 if(!isBillingUuid(userId))throw Error('storage');
 const text=storage.getItem(storageKey(userId));if(text===null)return null;
 if(text.length>16000)throw Error('storage');
 const v=JSON.parse(text);
 if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).some(k=>!['cart','idempotencyKey','orderId','invoiceId'].includes(k))||!validBillingCart(v.cart)||!isBillingUuid(v.idempotencyKey)||(v.orderId!==undefined&&!isBillingUuid(v.orderId))||(v.invoiceId!==undefined&&(!v.orderId||typeof v.invoiceId!=='string'||!/^[1-9]\d{0,15}$/.test(v.invoiceId))))throw Error('storage');
 return v as BillingAttempt;
}
export function shouldResumeBillingReturn(search:string,userId:string,recovery:boolean,storage:BillingStorage):boolean{
 if(recovery)return false;
 if(recoveryLinkOrder(search))return true; // Opens tariffs only; the server still verifies the order owner.
 try{
  const q=new URLSearchParams(search),names=['InvId','InvoiceID','Shp_mode','Shp_shop','IsTest'];
  if(names.some(k=>q.getAll(k).length>1)||q.has('InvId')&&q.has('InvoiceID')||q.get('Shp_mode')!=='live'||q.get('Shp_shop')!=='StaySee_AI'||q.has('IsTest')&&q.get('IsTest')!=='0')return false;
  const own=readBillingAttempt(userId,storage)??readRecoveryReference(storage,userId);return !!own?.orderId&&!!own.invoiceId&&(q.get('InvId')??q.get('InvoiceID'))===own.invoiceId;
 }catch{return false;}
}
export class BillingAttemptController{
 state:BillingAttemptState={phase:'loading'};
 private disposed=false;private busy=false;private abort=new AbortController();private listeners=new Set<(s:BillingAttemptState)=>void>();
 constructor(readonly userId:string,private api:BillingOrderApi,private storage:BillingStorage,private newKey:()=>string,private enabled:boolean){}
 subscribe(fn:(s:BillingAttemptState)=>void){this.listeners.add(fn);return()=>{this.listeners.delete(fn);};}
 dispose(){this.disposed=true;this.abort.abort();this.listeners.clear();}
 private update(next:BillingAttemptState){if(!this.disposed){this.state=next;for(const fn of this.listeners)fn(next);}}
 private save(attempt:BillingAttempt){this.storage.setItem(storageKey(this.userId),JSON.stringify(attempt));}
 async init(){
  if(this.disposed)return;
  try{const attempt=readBillingAttempt(this.userId,this.storage);this.update(attempt?{phase:attempt.orderId?'pending':'error',attempt,error:attempt.orderId?undefined:'unconfirmed'}:{phase:'ready'});if(attempt?.orderId)await this.check();}
  catch{this.update({phase:'error',error:'storage'});}
 }
 async start(cart:BillingCart):Promise<BillingCheckout|null>{
  if(!this.enabled){this.update({...this.state,error:'payments_disabled'});return null;}
  if(this.disposed||this.busy||this.state.attempt||this.state.phase!=='ready'||!validBillingCart(cart))return null;
  try{const attempt={cart:{...cart},idempotencyKey:this.newKey()};if(!isBillingUuid(attempt.idempotencyKey))throw Error();this.save(attempt);this.update({phase:'creating',attempt});}
  catch{this.update({phase:'error',error:'storage'});return null;}
  return this.retry();
 }
 async retry():Promise<BillingCheckout|null>{
  if(!this.enabled||this.disposed||this.busy||!this.state.attempt||(this.state.attempt.orderId&&(!this.state.result||this.state.result.order.status!=='pending'||this.state.phase!=='pending')))return null;
  this.busy=true;const attempt=this.state.attempt;this.update({phase:'creating',attempt});
  try{
   const created=await this.api.create(attempt.cart,attempt.idempotencyKey,this.abort.signal);if(this.disposed)return null;
   if(attempt.orderId&&attempt.orderId!==created.orderId)throw Error('invalid_response');
   if(attempt.invoiceId&&attempt.invoiceId!==created.checkout.fields.InvoiceID)throw Error('invalid_response');
   const next={...attempt,orderId:created.orderId,invoiceId:created.checkout.fields.InvoiceID};
   this.save(next);this.update({phase:'pending',attempt:next});return created.checkout;
  }catch(error){
   if(this.disposed)return null;
   if(!attempt.orderId&&error instanceof BillingPrecreationError){
    try{this.storage.removeItem(storageKey(this.userId));this.update({phase:'ready',error:error.message});}catch{this.update({phase:'error',attempt,error:'storage'});}return null;
   }
   let next=attempt;
   if(error instanceof BillingClientError&&error.orderId&&(!attempt.orderId||attempt.orderId===error.orderId)){
    next={...attempt,orderId:error.orderId};try{this.save(next);}catch{this.update({phase:'error',attempt:next,error:'storage'});return null;}
   }
   const message=error instanceof Error?error.message:'';
   this.update({phase:'error',attempt:next,error:['payments_disabled','terms_not_effective','consent_mismatch','monthly_plan_not_purchasable','monthly_order_pending','voice_pack_needs_plan','renewal_not_resolved','too_many_orders','session_changed','checkout_not_confirmed'].includes(message)?message:'unconfirmed'});return null;
  }finally{this.busy=false;}
 }
 async check(){
  if(this.disposed||this.busy||!this.state.attempt?.orderId)return;
  this.busy=true;const previous=this.state,attempt=previous.attempt!;
  try{const result=await this.api.status(attempt.orderId!,this.abort.signal);if(this.state.attempt?.orderId!==attempt.orderId)return;this.update({phase:result.order.status==='pending'?'pending':'result',attempt,result});}
  catch{if(this.state.attempt?.orderId===attempt.orderId)this.update({...previous,phase:'error',error:'status_unavailable'});}finally{this.busy=false;}
 }
 finish(){
  if(this.disposed||this.busy||this.state.result?.order.status!=='applied')return;
  try{this.storage.removeItem(storageKey(this.userId));this.update({phase:'ready'});}catch{this.update({...this.state,error:'storage'});}
 }
 forgetClosedOrder(id:string){
  if(this.disposed||this.state.phase==='creating'||this.state.attempt?.orderId!==id)return;
  try{this.storage.removeItem(storageKey(this.userId));this.update({phase:'ready'});}catch{this.update({...this.state,error:'storage'});}
 }
}
