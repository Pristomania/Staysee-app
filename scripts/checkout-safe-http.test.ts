import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {checkoutDeadlineDatabase,referralQuote,referralBuy,scalar,uid} from './lib/checkout-deadline-test-db.mjs';
import {createBillingHttp,type BillingHttpDeps} from '../supabase/functions/_shared/robokassaBillingHttp';
import {reconcileExpiredInitialCheckout} from '../supabase/functions/_shared/checkoutReconcile';
const key='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
test('new-create checks provider once for an expired owned invoice and admits only after authoritative closure',async()=>{
 const db=await checkoutDeadlineDatabase();try{
  await db.exec(readFileSync(new URL('../supabase/migrations/20261206080000_188_checkout_safe_resolution.sql',import.meta.url),'utf8'));
  const o=await referralBuy(db,await referralQuote(db,'pack100'));
  await db.query("UPDATE billing_live_orders SET expires_at=clock_timestamp()-interval '121 seconds' WHERE id=$1",[o.id]);
  let lookups=0;
  const reconcile:NonNullable<BillingHttpDeps['reconcile']>=async(owner,preferred,signal)=>reconcileExpiredInitialCheckout({
   claim:async(user,id)=>scalar(db,'SELECT claim_expired_checkout_check($1,$2) AS value',[user,id]),
   state:async(invoice)=>{assert.equal(invoice,String(o.invoice_id));lookups++;return -3;},
   finish:async(user,c,s)=>{await scalar(db,'SELECT finish_expired_checkout_check($1,$2,$3,$4) AS value',[user,c.orderId,c.token,s]);},
  },owner,preferred,signal);
  const q=await referralQuote(db,'pack100');
  const handler=createBillingHttp({config:{enabled:true,merchantLogin:'StaySee_AI',password1:'fixture-one',password2:'fixture-two',resultEnabled:true},authenticate:async()=>({id:uid,email:'fictional@example.invalid'}),reconcile,
   create:async()=>referralBuy(db,q,key),manage:async()=>null},'create');
  const response=await handler(new Request('https://api.example.invalid/create',{method:'POST',headers:{origin:'https://app.stayseeai.online','content-type':'application/json'},body:JSON.stringify({productId:'pack100',idempotencyKey:key,addVoice:false,offerHash:'a'.repeat(64),recurringText:'',fiscalText:'fixture'})}));
  assert.equal(response.status,200);assert.equal(lookups,1);
  assert.equal(await scalar(db,'SELECT count(*)::int AS value FROM billing_live_orders'),2);
 }finally{await db.close();}
});

test('replay cannot re-sign a still-unexpired invoice after provider money has been observed',async()=>{
 const db=await checkoutDeadlineDatabase();try{
  const q=await referralQuote(db,'pack100'),o=await referralBuy(db,q);
  await scalar(db,'SELECT record_billing_provider_state($1,20) AS value',[o.id]);
  const handler=createBillingHttp({config:{enabled:true,merchantLogin:'StaySee_AI',password1:'fixture-one',password2:'fixture-two',resultEnabled:true},authenticate:async()=>({id:uid,email:'fictional@example.invalid'}),
   create:async()=>referralBuy(db,q),manage:async()=>null,
   recovery:async(owner,id,resume)=>{assert.equal(owner,uid);assert.equal(id,o.id);assert.equal(resume,true);return scalar(db,'SELECT billing_resume_snapshot($1,$2) AS value',[owner,id]);}},'create');
  const response=await handler(new Request('https://api.example.invalid/create',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({productId:'pack100',idempotencyKey:key,addVoice:false,offerHash:'a'.repeat(64),recurringText:'',fiscalText:'fixture'})}));
  assert.equal(response.status,409);assert.deepEqual(await response.json(),{error:'checkout_not_resumable',orderId:o.id});
  assert.equal(await scalar(db,'SELECT count(*)::int AS value FROM billing_live_orders'),1);
 }finally{await db.close();}
});
