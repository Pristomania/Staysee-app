import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {BillingAttemptController} from '../src/lib/billingAttempt';
import type{BillingAttemptState}from'../src/lib/billingAttempt';
const path=new URL('../src/lib/billingTransition.ts',import.meta.url),lib=existsSync(path)?await import(path.href):null;
const cart={productId:'pack100' as const,addVoice:false,offerHash:'a'.repeat(64),recurringText:'',fiscalText:'Fictional receipt terms'};
const checkout={action:'https://auth.robokassa.ru/Merchant/Index.aspx',method:'POST' as const,fields:{InvoiceID:'2000000000001'}};
test('a failed provider handoff is reported and the existing invoice and idempotency key survive retry',async()=>{
 assert.ok(lib,'missing visible billing transition outcome');const values=new Map<string,string>(),seen:string[]=[];
 const store={getItem:(k:string)=>values.get(k)??null,setItem:(k:string,v:string)=>{values.set(k,v);},removeItem:(k:string)=>{values.delete(k);}};
 const c=new BillingAttemptController('11111111-1111-4111-8111-111111111111',{create:async(_c,k)=>{seen.push(k);return {orderId:'22222222-2222-4222-8222-222222222222',checkout};},status:async()=>({order:{status:'pending'}} as never)},store,()=> '33333333-3333-4333-8333-333333333333',true);
 await c.init();await c.start(cart);await c.check();const saved=Array.from(values.values())[0];const form=await c.retry();assert.ok(form);let calls=0;
 const signal=new AbortController().signal;
 assert.equal(await lib.transitionBillingCheckout(cart,form,signal,async()=>{calls++;throw Error('fictional blocked form');}),'failed');
 assert.equal(Array.from(values.values())[0],saved);assert.deepEqual(seen,['33333333-3333-4333-8333-333333333333','33333333-3333-4333-8333-333333333333']);assert.equal(calls,1);
 c.dispose();
});
test('aborted handoff never submits or reports a stale failure to the next owner',async()=>{
 assert.ok(lib);const abort=new AbortController();abort.abort();let calls=0;
 assert.equal(await lib.transitionBillingCheckout(cart,checkout,abort.signal,async()=>{calls++;}),'cancelled');assert.equal(calls,0);
 const later=new AbortController();assert.equal(await lib.transitionBillingCheckout(cart,checkout,later.signal,async()=>{later.abort();throw Error('late failure');}),'cancelled');
});

test('a later terminal payment read removes both retry control and stale handoff invitation',()=>{
 assert.ok(lib?.billingCheckoutCanResume,'missing shared panel retry predicate');
 const state={phase:'pending',attempt:{cart,idempotencyKey:'33333333-3333-4333-8333-333333333333',orderId:'22222222-2222-4222-8222-222222222222'},result:{order:{status:'pending'}}} as BillingAttemptState;
 assert.equal(lib.billingCheckoutCanResume(true,state),true);
 for(const status of ['paid_unfulfilled','expired','applied']){
  state.result!.order.status=status as never;state.phase='result';assert.equal(lib.billingCheckoutCanResume(true,state),false);
 }
});
