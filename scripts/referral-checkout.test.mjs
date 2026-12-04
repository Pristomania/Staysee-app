import assert from 'node:assert/strict';
import {test} from 'node:test';
import {referralDatabase,referralQuote,referralBuy,uid,other,rpc,scalar} from './lib/referral-test-db.mjs';
async function setup(){const db=await referralDatabase();await db.exec('update referral_settings set enabled=true');const w=await rpc(db,'get_my_referral_wallet',[],other);await rpc(db,'claim_referral_invitation',[w.code]);return db;}
const confirm=(db,o,amount=o.amount_kopecks)=>scalar(db,'select confirm_billing_live_order($1,$2) as value',[o.id,amount]);

test('first discount freezes exact receipt and queues 5% reward only on authenticated money confirmation',async()=>{
 const db=await setup();try{
  const q=await referralQuote(db);assert.equal(q.payableKopecks,236550);assert.equal(q.renewalPriceKopecks,249000);
  const o=await referralBuy(db,q);assert.equal(o.amount_kopecks,236550);assert.equal(JSON.parse(o.receipt_json).items[0].sum,2365.5);
  assert.equal((await rpc(db,'get_my_referral_wallet',[],other)).pendingKopecks,0);
  await assert.rejects(confirm(db,o,249000),/amount_mismatch/);
  assert.equal((await confirm(db,o)).status,'applied');assert.equal((await confirm(db,o)).duplicate,true);
  const w=await rpc(db,'get_my_referral_wallet',[],other);assert.equal(w.pendingKopecks,11827);assert.equal(w.availableKopecks,0);
  const next=await referralQuote(db,'pack100');assert.equal(next.welcomeDiscountKopecks,0);
  const sub=await scalar(db,'select to_jsonb(s) as value from billing_subscriptions s where last_order_id=$1',[o.id]);
  assert.equal(sub.accepted_amount_kopecks,249000);assert.equal(sub.last_billed_amount_kopecks,249000);
  assert.equal((await referralBuy(db,q)).id,o.id);
 }finally{await db.close();}
});
test('a different first purchase cannot get another 5% while the first is unresolved',async()=>{
 const db=await setup();try{
  const a=await referralQuote(db,'pack100'),b=await referralQuote(db,'basic');await referralBuy(db,a);
  await assert.rejects(referralBuy(db,b,'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'),/referral_first_order_pending|referral_quote_changed/);
 }finally{await db.close();}
});
test('stale or foreign quotes fail without creating money orders',async()=>{
 const db=await setup();try{
  const q=await referralQuote(db);await assert.rejects(referralBuy(db,q,undefined,other),/referral_quote_invalid/);
  await db.query("update referral_quotes set expires_at=clock_timestamp()-interval '1 second' where id=$1",[q.id]);
  await assert.rejects(referralBuy(db,q),/referral_quote_invalid/);
  assert.equal(await scalar(db,'select count(*)::int as value from billing_live_orders'),0);
 }finally{await db.close();}
});
test('a full manual refund reverses pending reward and cannot recreate welcome eligibility',async()=>{
 const db=await setup();try{
  const q=await referralQuote(db,'pack100'),o=await referralBuy(db,q);await confirm(db,o);
  await scalar(db,'select record_full_manual_billing_refund($1,$2,$3,$4,$5) as value',[o.id,uid,String(o.invoice_id),o.amount_kopecks,'fixture-full-return']);
  const w=await rpc(db,'get_my_referral_wallet',[],other);assert.equal(w.pendingKopecks,0);assert.equal(w.availableKopecks,0);
  assert.equal((await referralQuote(db,'pack100')).welcomeDiscountKopecks,0);
  assert.equal((await confirm(db,o)).duplicate,true);assert.equal((await rpc(db,'get_my_referral_wallet',[],other)).pendingKopecks,0);
 }finally{await db.close();}
});
test('bonus spend reserves, applies once, and restores exact points after manual refund',async()=>{
 const db=await referralDatabase();try{
  await db.exec('update referral_settings set enabled=true');
  await scalar(db,"select referral_write($1,'fixture-bonus',60000,0,0,'adjustment',null) as value",[uid]);
  const q=await referralQuote(db,'pack100',true);assert.equal(q.bonusDiscountKopecks,29700);
  const o=await referralBuy(db,q);let w=await rpc(db,'get_my_referral_wallet');assert.equal(w.availableKopecks,30300);assert.equal(w.reservedKopecks,29700);
  await confirm(db,o);await confirm(db,o);w=await rpc(db,'get_my_referral_wallet');assert.equal(w.availableKopecks,30300);assert.equal(w.reservedKopecks,0);
  await scalar(db,'select record_full_manual_billing_refund($1,$2,$3,$4,$5) as value',[o.id,uid,String(o.invoice_id),o.amount_kopecks,'fixture-bonus-return']);
  w=await rpc(db,'get_my_referral_wallet');assert.equal(w.availableKopecks,60000);assert.equal(w.reservedKopecks,0);
 }finally{await db.close();}
});
