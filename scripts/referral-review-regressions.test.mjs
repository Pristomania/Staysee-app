import assert from 'node:assert/strict';
import {test} from 'node:test';
import {referralDatabase,referralQuote,referralBuy,uid,other,rpc,scalar,selectRenewalBonus} from './lib/referral-test-db.mjs';
const confirm=(db,o)=>scalar(db,'select confirm_billing_live_order($1,$2) as value',[o.id,o.amount_kopecks]);
const credit=(db,n)=>scalar(db,"select referral_write($1,'review-credit',$2,0,0,'adjustment',null) as value",[uid,n]);
const refund=(db,o,ref='review-refund-full')=>scalar(db,'select record_full_manual_billing_refund($1,$2,$3,$4,$5) as value',[o.id,uid,String(o.invoice_id),o.amount_kopecks,ref]);
async function setup(){const db=await referralDatabase();await db.exec('update referral_settings set enabled=true');return db;}
test('paid-unfulfilled full return settles its own held points instead of leaving a phantom reserve',async()=>{
 const db=await setup();try{
  await credit(db,30000);const o=await referralBuy(db,await referralQuote(db,'pack100',true));await db.query('update user_usage_tiers set is_suspended=true where user_id=$1',[uid]);
  assert.equal((await confirm(db,o)).status,'paid_unfulfilled');await refund(db,o);await db.query('update user_usage_tiers set is_suspended=false where user_id=$1',[uid]);
  const w=await rpc(db,'get_my_referral_wallet');assert.equal(w.availableKopecks,30000);assert.equal(w.reservedKopecks,0);
 }finally{await db.close();}
});
test('paid after definitive failure records money for reconciliation and never fulfils or mints points',async()=>{
 const db=await setup();try{
  await credit(db,30000);const o=await referralBuy(db,await referralQuote(db,'pack100',true));
  await scalar(db,"select mark_billing_dispatch($1,'failed') as value",[o.id]);
  assert.equal((await confirm(db,o)).status,'paid_unfulfilled');assert.equal(await scalar(db,"select count(*)::int as value from message_packs where payment_ref=$1",['robokassa-live:'+o.id]),0);
  await refund(db,o);const w=await rpc(db,'get_my_referral_wallet');assert.equal(w.availableKopecks,30000);assert.equal(w.reservedKopecks,0);
 }finally{await db.close();}
});
test('valid legacy 160-character full-return reference is still accepted with referral admissions off',async()=>{
 const db=await setup();try{
  const o=await referralBuy(db,await referralQuote(db,'pack100'));await confirm(db,o);await db.exec('update referral_settings set enabled=false');
  assert.equal((await refund(db,o,'a'.repeat(160))).recorded,true);
 }finally{await db.close();}
});
test('a definitively failed unpaid ordinary order does not consume first-buyer invitation eligibility',async()=>{
 const db=await setup();try{
  const o=await referralBuy(db,await referralQuote(db,'pack100'));await scalar(db,"select mark_billing_dispatch($1,'failed') as value",[o.id]);
  const code=(await rpc(db,'get_my_referral_wallet',[],other)).code;assert.equal((await rpc(db,'claim_referral_invitation',[code])).claimed,true);
 }finally{await db.close();}
});
test('bonus consent pins gross price and due date, not just an unchanged discount',async()=>{
 const db=await setup();try{
  const o=await referralBuy(db,await referralQuote(db));await confirm(db,o);await credit(db,10000);
  const s=await scalar(db,'select to_jsonb(s) as value from billing_subscriptions s where last_order_id=$1',[o.id]);const price=await scalar(db,"select revision as value from billing_product_prices where product_id='basic'");
  await db.exec("update billing_product_prices set amount_kopecks=259000 where product_id='basic'");
  await assert.rejects(rpc(db,'set_my_renewal_bonus',[s.id,true,10000,249000,s.next_charge_at,price]),/referral_quote_changed/);
 }finally{await db.close();}
});
test('stale due reservation is held for re-consent without throwing out of the renewal batch',async()=>{
 const db=await setup();try{
  const o=await referralBuy(db,await referralQuote(db));await confirm(db,o);await credit(db,50000);
  const s=await scalar(db,'select to_jsonb(s) as value from billing_subscriptions s where last_order_id=$1',[o.id]);
  await selectRenewalBonus(db,s.id,true,50000);
  await db.exec("update user_usage_tiers set paid_access_until=clock_timestamp()-interval '1 second' where access_source='purchase'; update billing_subscriptions set paid_until=(select paid_access_until from user_usage_tiers where user_id=billing_subscriptions.user_id),next_charge_at=(select paid_access_until from user_usage_tiers where user_id=billing_subscriptions.user_id); update referral_reservations set due_at=(select next_charge_at from billing_subscriptions where id=subscription_id); update billing_product_prices set amount_kopecks=259000 where product_id='basic'");
  assert.equal(await scalar(db,'select prepare_billing_renewal($1) as value',[s.id]),null);
  assert.equal(await scalar(db,'select count(*)::int as value from referral_renewal_holds'),1);
  await selectRenewalBonus(db,s.id,false,0);
  assert.equal(await scalar(db,'select count(*)::int as value from referral_renewal_holds'),1,'removing stale points must not silently authorize the higher full debit');
  assert.equal((await rpc(db,'get_my_referral_renewal',[s.id])).requiresReconsent,true);
  await selectRenewalBonus(db,s.id,true,50000);
  assert.equal(await scalar(db,'select count(*)::int as value from referral_renewal_holds'),0);
 }finally{await db.close();}
});
