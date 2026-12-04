import assert from 'node:assert/strict';
import {test} from 'node:test';
import {referralDatabase,referralQuote,referralBuy,uid,other,rpc,scalar} from './lib/referral-test-db.mjs';
const confirm=(db,o)=>scalar(db,'select confirm_billing_live_order($1,$2) as value',[o.id,o.amount_kopecks]);
async function setup(){const db=await referralDatabase();await db.exec('update referral_settings set enabled=true');const o=await referralBuy(db,await referralQuote(db));await confirm(db,o);const s=await scalar(db,'select to_jsonb(s) as value from billing_subscriptions s where last_order_id=$1',[o.id]);return {db,s};}
async function due(db,s){await db.query("update user_usage_tiers set paid_access_until=clock_timestamp()-interval '1 second' where user_id=$1",[uid]);await db.query('update billing_subscriptions set paid_until=(select paid_access_until from user_usage_tiers where user_id=$1),next_charge_at=(select paid_access_until from user_usage_tiers where user_id=$1) where id=$2',[uid,s.id]);await db.query('update referral_reservations set due_at=(select next_charge_at from billing_subscriptions where id=$1) where subscription_id=$1',[s.id]);}

test('one selected renewal spends the reservation, then resets to the ordinary price',async()=>{
 const {db,s}=await setup();try{
  await scalar(db,"select referral_write($1,'renew-credit',100000,0,0,'adjustment',null) as value",[uid]);
  await rpc(db,'set_my_renewal_bonus',[s.id,true,74700]);await due(db,s);
  const o=await scalar(db,'select prepare_billing_renewal($1) as value',[s.id]);assert.equal(o.amount_kopecks,174300);assert.equal(JSON.parse(o.receipt_json).items[0].sum,1743);
  assert.equal(await scalar(db,'select prepare_billing_renewal($1) as value',[s.id]),null);
  await confirm(db,o);assert.equal((await rpc(db,'get_my_referral_wallet')).reservedKopecks,0);
  await due(db,s);const next=await scalar(db,'select prepare_billing_renewal($1) as value',[s.id]);assert.equal(next.amount_kopecks,249000);
 }finally{await db.close();}
});
test('ordinary cancellation releases a future selection without consuming any balance',async()=>{
 const {db,s}=await setup();try{
  await scalar(db,"select referral_write($1,'cancel-credit',50000,0,0,'adjustment',null) as value",[uid]);
  await rpc(db,'set_my_renewal_bonus',[s.id,true,50000]);await rpc(db,'cancel_my_subscription',[s.id]);
  const w=await rpc(db,'get_my_referral_wallet');assert.equal(w.availableKopecks,50000);assert.equal(w.reservedKopecks,0);
 }finally{await db.close();}
});
test('unknown dispatch holds bonus reservation, definitive failed dispatch releases it once',async()=>{
 const {db,s}=await setup();try{
  await scalar(db,"select referral_write($1,'unknown-credit',50000,0,0,'adjustment',null) as value",[uid]);
  await rpc(db,'set_my_renewal_bonus',[s.id,true,50000]);await due(db,s);const o=await scalar(db,'select prepare_billing_renewal($1) as value',[s.id]);
  await scalar(db,"select mark_billing_dispatch($1,'unknown') as value",[o.id]);assert.equal((await rpc(db,'get_my_referral_wallet')).reservedKopecks,50000);
  await scalar(db,"select mark_billing_dispatch($1,'failed') as value",[o.id]);await scalar(db,"select mark_billing_dispatch($1,'failed') as value",[o.id]);
  const w=await rpc(db,'get_my_referral_wallet');assert.equal(w.reservedKopecks,0);assert.equal(w.availableKopecks,50000);
 }finally{await db.close();}
});
test('reward correction cannot silently increase the already promised next debit',async()=>{
 const {db,s}=await setup();try{
  await scalar(db,"select referral_write($1,'reserve-credit',50000,0,0,'adjustment',null) as value",[uid]);
  await rpc(db,'set_my_renewal_bonus',[s.id,true,50000]);
  await scalar(db,"select referral_write($1,'reward-reversal',-50000,0,0,'refund',null) as value",[uid]);
  assert.equal((await rpc(db,'get_my_referral_wallet')).availableKopecks,-50000);
  await due(db,s);const o=await scalar(db,'select prepare_billing_renewal($1) as value',[s.id]);assert.equal(o.amount_kopecks,199000);
 }finally{await db.close();}
});
