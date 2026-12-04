import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {referralDatabase,referralQuote,referralBuy,uid,other,scalar} from './lib/referral-test-db.mjs';
const migration=new URL('../supabase/migrations/20261205010000_173_checkout_recovery.sql',import.meta.url);
async function database(){
 const db=await referralDatabase();
 await db.exec('UPDATE referral_settings SET enabled=true');
 // Existing consent function's contract; its own real schema/trigger tests run separately.
 await db.exec(`CREATE TABLE fixture_marketing(user_id uuid PRIMARY KEY,allowed boolean);
 CREATE FUNCTION public.can_send_marketing_email(uuid) RETURNS boolean LANGUAGE sql AS $$SELECT coalesce((SELECT allowed FROM public.fixture_marketing WHERE user_id=$1),false)$$;`);
 if(existsSync(migration))await db.exec(readFileSync(migration,'utf8'));
 return db;
}
const recover=(db,user=uid,id=null)=>scalar(db,'select billing_recovery_orders($1,$2) as value',[user,id]);
const resume=(db,id,user=uid)=>scalar(db,'select billing_resume_snapshot($1,$2) as value',[user,id]);

test('server recovery is own-only and reopens exact immutable order without another purchase',async()=>{
 const db=await database();try{
  const q=await referralQuote(db),o=await referralBuy(db,q);
  const list=await recover(db);assert.equal(list.length,1);assert.equal(list[0].orderId,o.id);assert.equal(list[0].disposition,'resumable');
  assert.deepEqual(await recover(db,other,o.id),[]);
  const before=await scalar(db,'select count(*)::int as value from billing_live_orders');
  await db.exec("UPDATE billing_product_prices SET amount_kopecks=999900 WHERE product_id='basic'");
  const saved=await resume(db,o.id);assert.equal(saved.snapshot.id,o.id);assert.equal(saved.snapshot.invoice_id,o.invoice_id);
  assert.equal(saved.snapshot.receipt_json,o.receipt_json);assert.equal(saved.order.amountKopecks,o.amount_kopecks);
  assert.equal(await scalar(db,'select count(*)::int as value from billing_live_orders'),before);
  await assert.rejects(resume(db,o.id,other),/checkout_not_resumable/);
  await db.exec('SET ROLE authenticated');await assert.rejects(recover(db),/permission denied/);await db.exec('RESET ROLE');
  await db.query('UPDATE profiles SET room_deletion_requested_at=clock_timestamp() WHERE id=$1',[uid]);
  assert.deepEqual(await recover(db),[]);await assert.rejects(resume(db,o.id),/checkout_not_resumable/);
 }finally{await db.close();}
});

test('expired or provider-processing orders cannot reopen; only authoritative closure removes pending card',async()=>{
 const db=await database();try{
  const o=await referralBuy(db,await referralQuote(db));
  await db.query("UPDATE billing_checkout_details SET provider_state=20,reconcile_checked_at=clock_timestamp() WHERE order_id=$1",[o.id]);
  assert.equal((await recover(db))[0].disposition,'checking');await assert.rejects(resume(db,o.id),/checkout_not_resumable/);
  await db.query("UPDATE billing_live_orders SET expires_at=clock_timestamp()-interval '16 minutes' WHERE id=$1",[o.id]);
  assert.equal((await recover(db))[0].disposition,'checking');
  await scalar(db,'select record_billing_provider_state($1,-3) as value',[o.id]);
  assert.deepEqual(await recover(db),[]);assert.equal((await recover(db,uid,o.id))[0].disposition,'closed');
  // A late signed callback remains the authority even after a known no-pay closure.
  await scalar(db,'select confirm_billing_live_order($1,$2) as value',[o.id,o.amount_kopecks]);
  assert.equal((await recover(db,uid,o.id))[0].disposition,'paid_unfulfilled');
 }finally{await db.close();}
});

test('unknown checked provider result never offers payment; plain never-checked initial order can resume',async()=>{
 const db=await database();try{
  const o=await referralBuy(db,await referralQuote(db));
  assert.equal((await recover(db))[0].disposition,'resumable');
  await db.query('UPDATE billing_checkout_details SET provider_state=100,reconcile_checked_at=NULL WHERE order_id=$1',[o.id]);
  assert.equal((await recover(db))[0].disposition,'checking');
  await db.query('UPDATE billing_checkout_details SET provider_state=NULL,reconcile_checked_at=clock_timestamp() WHERE order_id=$1',[o.id]);
  assert.equal((await recover(db))[0].disposition,'checking');
  await assert.rejects(resume(db,o.id),/checkout_not_resumable/);
 }finally{await db.close();}
});

test('one20minute reminder requires consent and is rechecked after payment, expiry or unsubscribe',async()=>{
 const db=await database();try{
  const o=await referralBuy(db,await referralQuote(db));
  await db.query("UPDATE billing_live_orders SET created_at=clock_timestamp()-interval '21 minutes' WHERE id=$1",[o.id]);
  await scalar(db,'select queue_billing_notices() as value');
  assert.equal(await scalar(db,"select count(*)::int as value from billing_notification_outbox where event='checkout_reminder'"),0);
  await db.query('INSERT INTO fixture_marketing VALUES($1,true)',[uid]);
  await scalar(db,'select queue_billing_notices() as value');await scalar(db,'select queue_billing_notices() as value');
  assert.equal(await scalar(db,"select count(*)::int as value from billing_notification_outbox where event='checkout_reminder'"),1);
  assert.equal(await scalar(db,'select billing_checkout_reminder_allowed($1) as value',[o.id]),true);
  await db.exec('UPDATE fixture_marketing SET allowed=false');
  assert.equal(await scalar(db,'select billing_checkout_reminder_allowed($1) as value',[o.id]),false);
  await db.exec('UPDATE fixture_marketing SET allowed=true');
  await scalar(db,'select confirm_billing_live_order($1,$2) as value',[o.id,o.amount_kopecks]);
  assert.equal(await scalar(db,'select billing_checkout_reminder_allowed($1) as value',[o.id]),false);
 }finally{await db.close();}
});

test('database live-create kill switch blocks re-signing and reminders but keeps owner status readable',async()=>{
 const db=await database();try{
  const o=await referralBuy(db,await referralQuote(db));
  await db.query('INSERT INTO fixture_marketing VALUES($1,true)',[uid]);
  await db.query("UPDATE billing_live_orders SET created_at=clock_timestamp()-interval '21 minutes' WHERE id=$1",[o.id]);
  assert.equal(await scalar(db,'select billing_checkout_reminder_allowed($1) as value',[o.id]),true);
  await db.exec('UPDATE billing_live_settings SET create_enabled=false');
  await assert.rejects(resume(db,o.id),/checkout_not_resumable/);
  assert.equal((await recover(db,uid,o.id)).length,1);
  assert.equal(await scalar(db,'select billing_checkout_reminder_allowed($1) as value',[o.id]),false);
 }finally{await db.close();}
});
