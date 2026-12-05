import test from'node:test';import assert from'node:assert/strict';import{readFileSync}from'node:fs';
import{checkoutDeadlineDatabase,deadlineMigration,referralQuote,referralBuy,scalar,uid,other}from'./lib/checkout-deadline-test-db.mjs';
test('new live initial invoice uses the same58minute deadline in its immutable checkout snapshot',async()=>{
 const db=await checkoutDeadlineDatabase();try{
  const o=await referralBuy(db,await referralQuote(db,'pack100'));
  assert.equal(await scalar(db,'SELECT extract(epoch FROM expires_at-created_at)::int AS value FROM billing_live_orders WHERE id=$1',[o.id]),3480);
  assert.equal((await scalar(db,'SELECT billing_checkout_snapshot($1) AS value',[o.id])).expires_at,o.expires_at);
 }finally{await db.close();}
});
const claim=(db,user=uid,id=null)=>scalar(db,'SELECT claim_expired_checkout_check($1,$2) AS value',[user,id]);
const finish=(db,c,state,user=uid)=>scalar(db,'SELECT finish_expired_checkout_check($1,$2,$3,$4) AS value',[user,c.orderId,c.token,state]);
const expire=(db,id)=>db.query("UPDATE billing_live_orders SET expires_at=clock_timestamp()-interval '1 second' WHERE id=$1",[id]);
const recover=(db,id=null)=>scalar(db,'SELECT billing_recovery_orders($1,$2) AS value',[uid,id]);
test('installing the deadline never changes an existing signed invoice or its replay',async()=>{
 const db=await checkoutDeadlineDatabase(false);try{
  const q=await referralQuote(db,'pack100'),o=await referralBuy(db,q);
  await db.exec(readFileSync(deadlineMigration,'utf8'));
  const replay=await referralBuy(db,q);assert.equal(replay.expires_at,o.expires_at);
  assert.equal(await scalar(db,'SELECT extract(epoch FROM expires_at-created_at)::int AS value FROM billing_live_orders WHERE id=$1',[o.id]),3600);
 }finally{await db.close();}
});
test('absence is checked only after saved expiry and closes without the old15minute extra wait',async()=>{
 const db=await checkoutDeadlineDatabase();try{
  const o=await referralBuy(db,await referralQuote(db,'pack100'));assert.equal(await claim(db),null);
  await scalar(db,'SELECT record_billing_provider_state($1,-3) AS value',[o.id]);
  assert.equal((await recover(db))[0].disposition,'resumable','absence before invoice expiry does not cancel it');
  await db.query('UPDATE billing_checkout_details SET reconcile_checked_at=NULL WHERE order_id=$1',[o.id]);
  await expire(db,o.id);assert.equal((await recover(db))[0].disposition,'checking','clock alone is not final status');
  const c=await claim(db);assert.equal(c.orderId,o.id);assert.equal(c.invoiceId,String(o.invoice_id));
  await finish(db,c,-3);assert.deepEqual(await recover(db),[]);
  assert.equal((await recover(db,o.id))[0].disposition,'closed');
  assert.equal(await scalar(db,'SELECT count(*)::int AS value FROM billing_live_orders'),1);
  await scalar(db,'SELECT confirm_billing_live_order($1,$2) AS value',[o.id,o.amount_kopecks]);
  assert.equal((await recover(db,o.id))[0].disposition,'paid_unfulfilled','late signed money remains visible for resolution');
 }finally{await db.close();}
});
test('unknown, initiated, processing and paid-without-Result cannot become unpaid by timeout',async()=>{
 const db=await checkoutDeadlineDatabase();try{
  const o=await referralBuy(db,await referralQuote(db,'pack100'));await expire(db,o.id);
  for(const state of [null,5,20,50,80,100]){
   await db.query('UPDATE billing_checkout_details SET reconcile_checked_at=NULL WHERE order_id=$1',[o.id]);
   const c=await claim(db);assert.ok(c);await finish(db,c,state);
   assert.equal((await recover(db,o.id))[0].disposition,'checking',String(state));
   assert.equal(await scalar(db,'SELECT paid_at IS NULL AS value FROM billing_live_orders WHERE id=$1',[o.id]),true);
  }
  assert.equal(await scalar(db,'SELECT count(*)::int AS value FROM message_packs'),0,'status lookup cannot issue entitlements');
 }finally{await db.close();}
});
test('owned check lease prevents concurrent claims, cooldown and stale token completion',async()=>{
 const db=await checkoutDeadlineDatabase();try{
  const o=await referralBuy(db,await referralQuote(db,'pack100'));await expire(db,o.id);
  assert.equal(await claim(db,other,o.id),null);const a=await claim(db);assert.ok(a);assert.equal(await claim(db),null);
  await finish(db,a,-3,other);assert.equal((await recover(db,o.id))[0].disposition,'checking');
  await db.exec("UPDATE billing_checkout_details SET checkout_reconcile_until=clock_timestamp()-interval '1 second'");
  const b=await claim(db);assert.ok(b);assert.notEqual(a.token,b.token);
  await finish(db,a,-3);assert.equal((await recover(db,o.id))[0].disposition,'checking');
  await finish(db,b,null);assert.equal(await claim(db),null);
  await db.exec("UPDATE billing_checkout_details SET reconcile_checked_at=clock_timestamp()-interval '61 seconds'");
  assert.ok(await claim(db));
 }finally{await db.close();}
});
test('new lease RPCs are service-only and suspended or deleting owners cannot initiate checks',async()=>{
 const db=await checkoutDeadlineDatabase();try{
  const o=await referralBuy(db,await referralQuote(db,'pack100'));await expire(db,o.id);
  for(const role of ['anon','authenticated','staysee_billing_worker']){
   await db.exec('SET ROLE '+role);await assert.rejects(claim(db),/permission denied/);await db.exec('RESET ROLE');
  }
  await db.query('UPDATE user_usage_tiers SET is_suspended=true WHERE user_id=$1',[uid]);assert.equal(await claim(db),null);
  await db.query('UPDATE user_usage_tiers SET is_suspended=false WHERE user_id=$1',[uid]);
  await db.query('UPDATE profiles SET room_deletion_requested_at=clock_timestamp() WHERE id=$1',[uid]);assert.equal(await claim(db),null);
 }finally{await db.close();}
});
test('a stale no-payment response cannot override processing or already observed provider money',async()=>{
 const db=await checkoutDeadlineDatabase();try{
  const o=await referralBuy(db,await referralQuote(db,'pack100'));await expire(db,o.id);const c=await claim(db);
  await scalar(db,'SELECT record_billing_provider_state($1,20) AS value',[o.id]);
  await finish(db,c,-3);
  assert.equal((await recover(db,o.id))[0].disposition,'checking');
  assert.equal(await scalar(db,'SELECT provider_state AS value FROM billing_checkout_details WHERE order_id=$1',[o.id]),20);
  await scalar(db,'SELECT record_billing_provider_state($1,-3) AS value',[o.id]);
  assert.equal((await recover(db,o.id))[0].disposition,'checking','worker stale absence cannot erase processing either');
  await scalar(db,'SELECT record_billing_provider_state($1,100) AS value',[o.id]);
  await scalar(db,'SELECT record_billing_provider_state($1,10) AS value',[o.id]);
  assert.equal(await scalar(db,'SELECT provider_state AS value FROM billing_checkout_details WHERE order_id=$1',[o.id]),100);
 }finally{await db.close();}
});
test('a concurrent newer check invalidates either writer before even a stale final failure can apply',async()=>{
 const db=await checkoutDeadlineDatabase();try{
  const o=await referralBuy(db,await referralQuote(db,'pack100'));await expire(db,o.id);
  const seen=await scalar(db,'SELECT reconcile_checked_at::text AS value FROM billing_checkout_details WHERE order_id=$1',[o.id]);
  const c=await claim(db);await scalar(db,'SELECT record_billing_provider_state($1,20) AS value',[o.id]);
  await finish(db,c,10);assert.equal((await recover(db,o.id))[0].disposition,'checking','stale lease cannot overwrite a newer check');
  await scalar(db,'SELECT record_billing_provider_state_checked($1,10,$2) AS value',[o.id,seen]);
  assert.equal((await recover(db,o.id))[0].disposition,'checking','stale worker snapshot cannot overwrite a newer check');
  const current=await scalar(db,'SELECT reconcile_checked_at::text AS value FROM billing_checkout_details WHERE order_id=$1',[o.id]);
  await scalar(db,'SELECT record_billing_provider_state_checked($1,10,$2) AS value',[o.id,current]);
  assert.equal((await recover(db,o.id))[0].disposition,'closed','a current definitive failure still closes');
 }finally{await db.close();}
});
