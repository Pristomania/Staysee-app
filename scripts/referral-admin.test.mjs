import assert from 'node:assert/strict';
import {test} from 'node:test';
import {referralDatabase,uid,other,rpc,scalar} from './lib/referral-test-db.mjs';
test('only a verified admin can adjust a wallet, with reason and idempotent audit',async()=>{
 const db=await referralDatabase();try{
  await assert.rejects(scalar(db,'select admin_referral_adjust($1,$2,10000,$3,$4) as value',[uid,other,'fixture reason','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa']),/not_admin/);
  await db.query('insert into admin_users values($1)',[uid]);
  const args=[uid,other,10000,'fixture reason','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'];
  await scalar(db,'select admin_referral_adjust($1,$2,$3,$4,$5) as value',args);await scalar(db,'select admin_referral_adjust($1,$2,$3,$4,$5) as value',args);
  assert.equal((await rpc(db,'get_my_referral_wallet',[],other)).availableKopecks,10000);
  assert.equal(await scalar(db,"select count(*)::int as value from admin_audit_log where action='referral_adjust'"),1);
  await assert.rejects(rpc(db,'admin_referral_adjust',args,other),/permission denied/);
 }finally{await db.close();}
});
test('admin report separates actual spent points and maturation, bounds dates and preserves disabled mode',async()=>{
 const db=await referralDatabase();try{
  await db.query('insert into admin_users values($1)',[uid]);
  const result=await scalar(db,"select admin_referral_report($1,'2000-01-01','2100-01-01','',50,0) as value",[uid]);
  assert.equal(result.enabled,false);assert.equal(result.total,0);assert.deepEqual(result.operations,{maturedKopecks:0,spentKopecks:0,restoredKopecks:0,reversedKopecks:0});
  await assert.rejects(scalar(db,"select admin_referral_report($1,'2100-01-01','2000-01-01','',50,0) as value",[uid]),/invalid_referral_filter/);
 }finally{await db.close();}
});
