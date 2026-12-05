import test from 'node:test';import assert from'node:assert/strict';
import{checkoutDeadlineDatabase,referralQuote,referralBuy,scalar,uid}from'./lib/checkout-deadline-test-db.mjs';
import{reconcileExpiredInitialCheckout}from'../supabase/functions/_shared/checkoutReconcile.ts';
test('expiry reconciliation removes only a provider-confirmed unpaid order and never creates a purchase',async()=>{
 const db=await checkoutDeadlineDatabase();let calls=0;try{
  const o=await referralBuy(db,await referralQuote(db,'pack100'));
  const deps={claim:async(user:string,id:string|null)=>scalar(db,'SELECT claim_expired_checkout_check($1,$2) AS value',[user,id]),
   state:async(invoice:string)=>{calls++;assert.equal(invoice,String(o.invoice_id));return -3;},
   finish:async(user:string,c:{orderId:string;token:string},state:number|null)=>{await scalar(db,'SELECT finish_expired_checkout_check($1,$2,$3,$4) AS value',[user,c.orderId,c.token,state]);}};
  await reconcileExpiredInitialCheckout(deps,uid,null,new AbortController().signal);assert.equal(calls,0,'live invoice is not checked/closed');
  await db.query("UPDATE billing_live_orders SET expires_at=clock_timestamp()-interval '1 second' WHERE id=$1",[o.id]);
  await reconcileExpiredInitialCheckout(deps,uid,null,new AbortController().signal);
  assert.deepEqual(await scalar(db,'SELECT billing_recovery_orders($1,NULL) AS value',[uid]),[]);
  await reconcileExpiredInitialCheckout(deps,uid,null,new AbortController().signal);assert.equal(calls,1);
  assert.equal(await scalar(db,'SELECT count(*)::int AS value FROM billing_live_orders'),1);
 }finally{await db.close();}
});
test('a provider timeout is recorded as unknown, never as absent',async()=>{
 const token='22222222-2222-4222-8222-222222222222',seen:(number|null)[]=[];
 await reconcileExpiredInitialCheckout({claim:async()=>({orderId:uid,invoiceId:'2000000000000',token}),state:async()=>{throw Error('fictional timeout');},finish:async(_user,_claim,state)=>{seen.push(state);}},uid,null,new AbortController().signal);
 assert.deepEqual(seen,[null]);
});
