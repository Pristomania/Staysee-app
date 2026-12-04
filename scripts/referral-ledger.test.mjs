import assert from 'node:assert/strict';
import {test} from 'node:test';
import {referralDatabase,uid,other,rpc,scalar,selectRenewalBonus} from './lib/referral-test-db.mjs';

const enabled=async db=>db.exec('update referral_settings set enabled=true');
const wallet=(db,user=uid)=>rpc(db,'get_my_referral_wallet',[],user);
const seed=(db,user,amount,key='fixture-credit')=>scalar(db,'select referral_write($1,$2,$3,0,0,$4,null) as value',[user,key,amount,'adjustment']);
test('owner operation history is bounded and contains no counterparty, order or source identifiers',async()=>{
 const db=await referralDatabase();try{await seed(db,uid,10000);const history=await rpc(db,'get_my_referral_history',[0,20]);assert.equal(history.rows.length,1);const row=history.rows[0];assert.equal(row.availableDeltaKopecks,10000);assert.deepEqual(Object.keys(row).sort(),['createdAt','id','kind','availableDeltaKopecks','pendingDeltaKopecks','reservedDeltaKopecks'].sort());assert.equal((await rpc(db,'get_my_referral_history',[0,20],other)).rows.length,0);}finally{await db.close();}
});

test('deleting Auth removes invitation credentials and wallet, but anonymizes the financial journal',async()=>{
 const db=await referralDatabase();try{
  await enabled(db);await wallet(db,other);await seed(db,other,10000);
  await db.query('delete from auth.users where id=$1',[other]);
  assert.equal(await scalar(db,'select count(*)::int as value from referral_codes where user_id=$1',[other]),0);
  assert.equal(await scalar(db,'select count(*)::int as value from referral_wallets where user_id=$1',[other]),0);
  assert.equal(await scalar(db,'select user_id as value from referral_ledger where source_key=$1',['fixture-credit']),null);
 }finally{await db.close();}
});

test('off mode exposes no usable invitation and cannot create a referral',async()=>{
 const db=await referralDatabase();try{
  const w=await wallet(db);assert.equal(w.enabled,false);assert.equal(w.code,null);assert.equal(w.availableKopecks,0);
  await assert.rejects(rpc(db,'claim_referral_invitation',['a'.repeat(32)]),/referrals_disabled/);
 }finally{await db.close();}
});
test('only an eligible first buyer can accept one opaque invitation, without friend identity disclosure',async()=>{
 const db=await referralDatabase();try{
  await enabled(db);const code=(await wallet(db,other)).code;assert.match(code,/^[a-f0-9]{32}$/);
  assert.equal((await rpc(db,'claim_referral_invitation',[code])).claimed,true);
  assert.equal((await rpc(db,'claim_referral_invitation',[code])).duplicate,true);
  const w=await wallet(db);assert.equal(w.welcomeEligible,true);assert.equal('inviterId' in w,false);
  assert.equal((await wallet(db,other)).invitationCount,1);
  await assert.rejects(rpc(db,'claim_referral_invitation',[(await wallet(db)).code],other),/referral_cycle/);
 }finally{await db.close();}
});
test('self invitation, replacement inviter and previous paid accounts are rejected',async()=>{
 const db=await referralDatabase();try{
  await enabled(db);const own=(await wallet(db)).code;await assert.rejects(rpc(db,'claim_referral_invitation',[own]),/self_referral/);
  await db.query('update user_usage_tiers set first_real_purchase_at=clock_timestamp() where user_id=$1',[uid]);
  await assert.rejects(rpc(db,'claim_referral_invitation',[(await wallet(db,other)).code]),/referral_not_eligible/);
 }finally{await db.close();}
});
test('ordinary accounts cannot mint, read or alter financial journal entries',async()=>{
 const db=await referralDatabase();try{
  await enabled(db);await db.exec('set role authenticated');
  await assert.rejects(db.exec('select * from referral_wallets'),/permission denied/);
  await assert.rejects(db.query("select referral_write($1,'forged',100000,0,0,'adjustment',null)",[uid]),/permission denied/);
  await db.exec('reset role');await db.exec('set role anon');await assert.rejects(db.exec('select get_my_referral_wallet()'),/permission denied/);
 }finally{await db.exec('reset role');await db.close();}
});
test('journal source is idempotent and conflicting replay fails instead of granting twice',async()=>{
 const db=await referralDatabase();try{
  await seed(db,uid,50000);await seed(db,uid,50000);assert.equal((await wallet(db)).availableKopecks,50000);
  await assert.rejects(seed(db,uid,50001),/referral_idempotency_conflict/);
  assert.equal(await scalar(db,'select count(*)::int as value from referral_ledger'),1);
 }finally{await db.close();}
});
test('pending rewards become available only after 72h and mature once even when feature is paused',async()=>{
 const db=await referralDatabase();try{
  await seed(db,other,0,'fixture');
  await db.query("insert into referral_rewards(id,beneficiary_id,amount_kopecks,available_at) values('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',$1,11827,clock_timestamp()+interval '72 hours')",[other]);
  await scalar(db,"select referral_write($1,'pending:fixture',0,11827,0,'pending',null) as value",[other]);
  await db.exec('select mature_referral_rewards(100)');assert.equal((await wallet(db,other)).availableKopecks,0);
  assert.equal((await wallet(db,other)).pendingKopecks,11827);
  await db.exec("update referral_rewards set available_at=clock_timestamp()-interval '1 second'; select mature_referral_rewards(100); select mature_referral_rewards(100)");
  assert.equal((await wallet(db,other)).availableKopecks,11827);assert.equal((await wallet(db,other)).pendingKopecks,0);
 }finally{await db.close();}
});
test('renewal reserves at most 30% and canceling selection releases exactly once',async()=>{
 const db=await referralDatabase();try{
  await enabled(db);await seed(db,uid,100000);
  await db.query("insert into billing_subscriptions(id,user_id,merchant_login,plan_id,status,auto_renew,parent_invoice_id,accepted_amount_kopecks,offer_version,offer_hash,recurring_text,fiscal_text,paid_until,next_charge_at) values('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',$1,'StaySee_AI','basic','active',true,'2000000000100',249000,'fixture',$2,'fixture','fixture',clock_timestamp()+interval '1 day',clock_timestamp()+interval '1 day')",[uid,'a'.repeat(64)]);
  await assert.rejects(rpc(db,'set_my_renewal_bonus',['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',true,74701]),/referral_quote_changed/);
  const selected=await selectRenewalBonus(db,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',true,74700);assert.equal(selected.reservedKopecks,74700);
  assert.equal((await wallet(db)).availableKopecks,25300);assert.equal((await wallet(db)).reservedKopecks,74700);
  await assert.rejects(rpc(db,'set_my_renewal_bonus',['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',false,0],other),/subscription_not_found/);
  await selectRenewalBonus(db,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',false,0);await selectRenewalBonus(db,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',false,0);
  assert.equal((await wallet(db)).availableKopecks,100000);assert.equal((await wallet(db)).reservedKopecks,0);
 }finally{await db.close();}
});
