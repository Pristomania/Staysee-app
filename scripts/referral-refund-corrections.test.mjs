import assert from 'node:assert/strict';
import {test} from 'node:test';
import {referralDatabase,referralQuote,referralBuy,uid,other,rpc,scalar,selectRenewalBonus,asUser} from './lib/referral-test-db.mjs';
const confirm=(db,o)=>scalar(db,'select confirm_billing_live_order($1,$2) as value',[o.id,o.amount_kopecks]);
const refund=(db,o,n=o.amount_kopecks,key='correction-return')=>scalar(db,'select apply_referral_refund($1,$2,$3) as value',[o.id,n,key]);
async function setup(){
 const db=await referralDatabase();await db.exec('update referral_settings set enabled=true');
 await db.query("update user_usage_tiers set tier='free',access_source='manual',paid_access_until=null,unlimited_usage=false,first_real_purchase_at=null where user_id=$1",[other]);
 const own=await referralBuy(db,await referralQuote(db));await confirm(db,own);
 const s=await scalar(db,'select to_jsonb(s) as value from billing_subscriptions s where last_order_id=$1',[own.id]);
 const code=(await rpc(db,'get_my_referral_wallet',[],uid)).code;await rpc(db,'claim_referral_invitation',[code],other);
 const friend=await referralBuy(db,await referralQuote(db,'basic',false,other),'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',other);await confirm(db,friend);
 await db.exec("update referral_rewards set available_at=clock_timestamp()-interval '1 second'; select mature_referral_rewards(100)");
 return {db,s,friend};
}
async function conditional(db,s){
 await db.exec("update referral_settings set conditional_rules_version='1.1',conditional_rules_hash=repeat('c',64)");
 const state=await rpc(db,'get_my_referral_renewal',[s.id]);
 return rpc(db,'set_my_renewal_bonus',[s.id,true,11827,state.priceKopecks,state.nextChargeAt,state.priceRevision,true,'1.1','c'.repeat(64)]);
}
const wallet=db=>rpc(db,'get_my_referral_wallet');
const costs=db=>scalar(db,"select coalesce(sum(amount_kopecks) filter(where state='realized'),0)::int as value from referral_service_costs");
test('refund reverses unspent reward once and leaves an owner-only notice until explicit dismissal',async()=>{
 const {db,friend}=await setup();try{
  await refund(db,friend);await refund(db,friend);
  assert.equal((await wallet(db)).availableKopecks,0);assert.equal(await costs(db),0);
  let list=await rpc(db,'get_my_referral_notices',[0,20]);assert.equal(list.rows.length,1);
  assert.equal(list.rows[0].reason,'invited_purchase_refund');assert.equal(JSON.stringify(list).includes(other),false);
  const notice=list.rows[0];assert.equal((await rpc(db,'get_my_referral_notices',[0,20],other)).rows.length,0);
  assert.equal((await rpc(db,'dismiss_my_referral_notice',[notice.id],other)).dismissed,false);
  assert.equal((await rpc(db,'get_my_referral_notices',[0,20])).rows.length,1);
  assert.equal((await rpc(db,'dismiss_my_referral_notice',[notice.id])).dismissed,true);
  assert.equal((await rpc(db,'get_my_referral_notices',[0,20])).rows.length,0);
 }finally{await db.close();}
});
test('conditional future reserve shrinks on partial refund then disappears on full refund without cancelling renewal',async()=>{
 const {db,s,friend}=await setup();try{
  await conditional(db,s);await refund(db,friend,118275,'partial-return-1');
  let state=await rpc(db,'get_my_referral_renewal',[s.id]);assert.equal(state.reservedKopecks,5913);assert.equal(state.payableKopecks,243087);assert.equal(state.requiresReconsent,false);
  await refund(db,friend,friend.amount_kopecks,'partial-return-2');
  state=await rpc(db,'get_my_referral_renewal',[s.id]);assert.equal(state.reservedKopecks,0);assert.equal(state.payableKopecks,249000);assert.equal(state.requiresReconsent,false);
  assert.equal((await wallet(db)).availableKopecks,0);assert.equal(await costs(db),0);
  assert.equal(await scalar(db,'select auto_renew as value from billing_subscriptions where id=$1',[s.id]),true);
  const notices=await rpc(db,'get_my_referral_notices',[0,20]);assert.equal(notices.rows[0].payableKopecks,249000);assert.equal(notices.rows[0].previousPayableKopecks,243087);
 }finally{await db.close();}
});
test('spent reward becomes service cost, not negative balance or a deduction from later rewards',async()=>{
 const {db,friend}=await setup();try{
  const own=await referralBuy(db,await referralQuote(db,'pack100',true),'cccccccc-cccc-4ccc-8ccc-cccccccccccc');await confirm(db,own);
  await refund(db,friend);assert.equal((await wallet(db)).availableKopecks,0);assert.equal(await costs(db),11827);
  await refund(db,friend,friend.amount_kopecks,'same-total-new-reference');assert.equal(await costs(db),11827);
  await scalar(db,"select referral_write($1,'later-reward',1000,0,0,'adjustment',null) as value",[uid]);assert.equal((await wallet(db)).availableKopecks,1000);
 }finally{await db.close();}
});
test('frozen payment keeps debit; cancelled subsidy is not returned as spendable points',async()=>{
 const {db,friend}=await setup();try{
  const own=await referralBuy(db,await referralQuote(db,'pack100',true),'cccccccc-cccc-4ccc-8ccc-cccccccccccc');
  await refund(db,friend);assert.equal(await scalar(db,'select amount_kopecks as value from billing_live_orders where id=$1',[own.id]),87173);
  assert.equal(await scalar(db,"select sum(amount_kopecks)::int as value from referral_service_costs where state='committed'"),11827);
  await scalar(db,"select mark_billing_dispatch($1,'failed') as value",[own.id]);
  assert.equal((await wallet(db)).availableKopecks,0);assert.equal((await wallet(db)).reservedKopecks,0);assert.equal(await costs(db),0);
  assert.equal(await scalar(db,"select sum(amount_kopecks)::int as value from referral_service_costs where state='cancelled'"),11827);
 }finally{await db.close();}
});
test('legacy promised reserve is service-funded and becomes a realized cost only on payment',async()=>{
 const {db,s,friend}=await setup();try{
  await selectRenewalBonus(db,s.id,true,11827);await refund(db,friend);
  assert.equal((await rpc(db,'get_my_referral_renewal',[s.id])).payableKopecks,237173);assert.equal((await wallet(db)).availableKopecks,0);assert.equal(await costs(db),0);
  await db.query("update user_usage_tiers set paid_access_until=clock_timestamp()-interval '1 second' where user_id=$1",[uid]);
  await db.query('update billing_subscriptions set paid_until=(select paid_access_until from user_usage_tiers where user_id=$1),next_charge_at=(select paid_access_until from user_usage_tiers where user_id=$1) where id=$2',[uid,s.id]);
  await db.query('update referral_reservations set due_at=(select next_charge_at from billing_subscriptions where id=$1) where subscription_id=$1',[s.id]);
  const o=await scalar(db,'select prepare_billing_renewal($1) as value',[s.id]);await confirm(db,o);
  assert.equal(await costs(db),11827);const notices=await rpc(db,'get_my_referral_notices',[0,20]);assert.equal(notices.rows.length,1);assert.equal(notices.rows[0].paidKopecks,237173);
 }finally{await db.close();}
});
test('conditional consent is unavailable against old or mismatching published rules',async()=>{
 const {db,s}=await setup();try{
  const state=await rpc(db,'get_my_referral_renewal',[s.id]);
  await assert.rejects(rpc(db,'set_my_renewal_bonus',[s.id,true,11827,state.priceKopecks,state.nextChargeAt,state.priceRevision,true,'1.0','b'.repeat(64)]),/referral_rules_not_ready/);
  await db.exec('set role authenticated');await assert.rejects(db.exec('select * from referral_service_costs'),/permission denied/);await assert.rejects(db.exec('select * from referral_notices'),/permission denied/);
 }finally{await db.exec('reset role');await db.close();}
});
test('ordinary clients cannot create a new guaranteed reserve by omitting conditional consent',async()=>{
 const {db,s}=await setup();try{
  const state=await rpc(db,'get_my_referral_renewal',[s.id]);
  await assert.rejects(rpc(db,'set_my_renewal_bonus',[s.id,true,11827,state.priceKopecks,state.nextChargeAt,state.priceRevision]),/referral_rules_not_ready/);
 }finally{await db.close();}
});
test('turning off a friends renewal alone does not reverse their referral reward',async()=>{
 const {db,friend}=await setup();try{
  const sub=await scalar(db,'select id as value from billing_subscriptions where last_order_id=$1',[friend.id]);await rpc(db,'cancel_my_subscription',[sub],other);
  assert.equal((await wallet(db)).availableKopecks,11827);assert.equal((await rpc(db,'get_my_referral_notices',[0,20])).rows.length,0);assert.equal(await costs(db),0);
 }finally{await db.close();}
});
test('admin expenses preserve separate realized costs and require a verified administrator',async()=>{
 const {db,friend}=await setup();try{
  const own=await referralBuy(db,await referralQuote(db,'pack100',true),'cccccccc-cccc-4ccc-8ccc-cccccccccccc');await confirm(db,own);await refund(db,friend);
  await assert.rejects(scalar(db,"select admin_referral_expenses($1,'2000-01-01','2100-01-01',20,0) as value",[uid]),/not_admin/);
  await db.query('insert into admin_users values($1)',[uid]);
  const report=await scalar(db,"select admin_referral_expenses($1,'2000-01-01','2100-01-01',20,0) as value",[uid]);
  assert.equal(report.total,1);assert.deepEqual(report.totals,{realizedKopecks:11827,committedKopecks:0,cancelledKopecks:0});assert.equal(report.rows[0].source_order_id,friend.id);
  await assert.rejects(rpc(db,'admin_referral_expenses',[uid,'2000-01-01','2100-01-01',20,0]),/permission denied/);
 }finally{await db.close();}
});
test('a later own full or cumulative partial refund never restores invalidated service-funded points',async()=>{
 const {db,friend}=await setup();try{
  const own=await referralBuy(db,await referralQuote(db,'pack100',true),'cccccccc-cccc-4ccc-8ccc-cccccccccccc');await confirm(db,own);await refund(db,friend);
  await refund(db,own,43586,'own-partial-return');assert.equal((await wallet(db)).availableKopecks,0);
  assert.equal(await scalar(db,"select sum(amount_kopecks-recovered_kopecks)::int as value from referral_service_costs where state='realized'"),5914);
  await refund(db,own,own.amount_kopecks,'own-full-return');assert.equal((await wallet(db)).availableKopecks,0);assert.equal(await costs(db),0);
  await refund(db,own,own.amount_kopecks,'own-full-duplicate-total');assert.equal((await wallet(db)).availableKopecks,0);
 }finally{await db.close();}
});
test('a refund notice remains visible after the affected charge and reports its real paid amount',async()=>{
 const {db,s,friend}=await setup();try{
  await conditional(db,s);await refund(db,friend);
  // Advance the fictitious cycle consistently; never alter production timestamps.
  await db.query("update user_usage_tiers set paid_access_until=clock_timestamp()-interval '1 second' where user_id=$1",[uid]);
  await db.query('update billing_subscriptions set paid_until=(select paid_access_until from user_usage_tiers where user_id=$1),next_charge_at=(select paid_access_until from user_usage_tiers where user_id=$1) where id=$2',[uid,s.id]);
  await db.query('update referral_notices set due_at=(select next_charge_at from billing_subscriptions where id=$1) where subscription_id=$1',[s.id]);
  const o=await scalar(db,'select prepare_billing_renewal($1) as value',[s.id]);assert.equal(o.amount_kopecks,249000);await confirm(db,o);
  const notices=await rpc(db,'get_my_referral_notices',[0,20]);assert.equal(notices.rows.length,1);assert.equal(notices.rows[0].paidKopecks,249000);assert.ok(notices.rows[0].paidAt);
  assert.notEqual(notices.rows[0].dueAt,(await rpc(db,'get_my_referral_renewal',[s.id])).nextChargeAt);
 }finally{await db.close();}
});
test('ordinary PostgREST clients cannot bypass the edge admission gate through direct mutation RPCs',async()=>{
 const {db,s}=await setup();try{
  await assert.rejects(asUser(db,()=>db.query('select claim_referral_invitation($1)',['a'.repeat(32)])),/permission denied/);
  await assert.rejects(asUser(db,()=>db.query('select set_my_renewal_bonus($1,false,0)',[s.id])),/permission denied/);
  await assert.rejects(asUser(db,()=>db.query('select claim_referral_from_api($1,$2)',[other,'a'.repeat(32)])),/permission denied/);
 }finally{await db.close();}
});
