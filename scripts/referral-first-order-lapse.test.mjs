import assert from 'node:assert/strict';
import {test} from 'node:test';
import {referralDatabase,referralQuote,referralBuy,uid,other,rpc,scalar} from './lib/referral-test-db.mjs';

// An invited friend opens the payment of the first purchase and walks away. The provider normally closes such an order
// (the billing worker asks it after the deadline). If the provider never answers definitively, the friend must still be
// able to buy after a fixed time, and must not get a second 5% reward for the inviter.
const second='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
async function setup(){const db=await referralDatabase();await db.exec('update referral_settings set enabled=true');const w=await rpc(db,'get_my_referral_wallet',[],other);await rpc(db,'claim_referral_invitation',[w.code]);return db;}
const expiredAgo=(db,order,hours)=>db.query("update billing_live_orders set expires_at=clock_timestamp()-make_interval(hours=>$2) where id=$1",[order.id,hours]);
const confirm=(db,o)=>scalar(db,'select confirm_billing_live_order($1,$2) as value',[o.id,o.amount_kopecks]);
const rewards=(db)=>scalar(db,'select count(*)::int as value from referral_rewards');

test('an abandoned first order that expired recently still blocks a new one: the provider may still answer',async()=>{
 const db=await setup();try{
  const o=await referralBuy(db,await referralQuote(db,'pack100'));await expiredAgo(db,o,1);
  assert.equal((await referralQuote(db,'pack100')).welcomeDiscountKopecks,0);
  await assert.rejects(referralBuy(db,await referralQuote(db,'pack100'),second),/referral_first_order_pending/);
 }finally{await db.close();}
});

test('after the fixed waiting time the friend can buy again and still gets the welcome discount',async()=>{
 const db=await setup();try{
  const first=await referralBuy(db,await referralQuote(db,'pack100'));await expiredAgo(db,first,4);
  assert.equal((await rpc(db,'get_my_referral_wallet')).welcomeEligible,true);
  const q=await referralQuote(db,'pack100');assert.equal(q.welcomeDiscountKopecks,4950);assert.equal(q.payableKopecks,94050);
  const o=await referralBuy(db,q,second);assert.equal(o.amount_kopecks,94050);assert.notEqual(o.id,first.id);
  const link=await scalar(db,'select to_jsonb(l) as value from referral_links l where user_id=$1',[uid]);assert.equal(link.first_order_id,o.id);
 }finally{await db.close();}
});

test('the reward goes to the inviter once, even if the abandoned first order is paid late',async()=>{
 const db=await setup();try{
  const first=await referralBuy(db,await referralQuote(db,'pack100'));await expiredAgo(db,first,4);
  const o=await referralBuy(db,await referralQuote(db,'pack100'),second);
  assert.equal((await confirm(db,o)).status,'applied');assert.equal(await rewards(db),1);
  assert.equal((await rpc(db,'get_my_referral_wallet',[],other)).pendingKopecks,4702);
  await confirm(db,first);
  assert.equal(await rewards(db),1);assert.equal((await rpc(db,'get_my_referral_wallet',[],other)).pendingKopecks,4702);
 }finally{await db.close();}
});

test('a paid first order is never replaced, and a friend who has paid gets no second welcome discount',async()=>{
 const db=await setup();try{
  const first=await referralBuy(db,await referralQuote(db,'pack100'));await confirm(db,first);await expiredAgo(db,first,10);
  assert.equal((await rpc(db,'get_my_referral_wallet')).welcomeEligible,false);
  assert.equal((await referralQuote(db,'pack100')).welcomeDiscountKopecks,0);
  const link=await scalar(db,'select to_jsonb(l) as value from referral_links l where user_id=$1',[uid]);assert.equal(link.first_order_id,first.id);
 }finally{await db.close();}
});

test('a first order that is not expired stays protected however long ago it was made',async()=>{
 const db=await setup();try{
  const first=await referralBuy(db,await referralQuote(db,'pack100'));
  await db.query("update billing_live_orders set created_at=clock_timestamp()-interval '10 hours' where id=$1",[first.id]);
  await assert.rejects(referralBuy(db,await referralQuote(db,'pack100'),second),/referral_first_order_pending/);
 }finally{await db.close();}
});
