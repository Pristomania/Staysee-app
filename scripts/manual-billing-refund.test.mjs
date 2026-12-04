import assert from 'node:assert/strict';
import test from 'node:test';
import {existsSync,readFileSync} from 'node:fs';
import {recurringDatabase,uid,other,scalar} from './lib/recurring-billing-test-db.mjs';
const migration=new URL('../supabase/migrations/20261204170000_163_manual_billing_refunds.sql',import.meta.url);
async function database(){const db=await recurringDatabase();await db.exec('CREATE TABLE admin_users(user_id uuid PRIMARY KEY); CREATE TABLE admin_audit_log(admin_id uuid,action text,target_user_id uuid,details jsonb);');if(existsSync(migration))await db.exec(readFileSync(migration,'utf8'));return db;}
const keys=['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','cccccccc-cccc-4ccc-8ccc-cccccccccccc'];
async function buy(db,product='basic',key=keys[0],voice=false){
 const amount=product==='premium'?490000:249000;
 const recurring=['basic','premium'].includes(product)?await scalar(db,"select billing_recurring_consent($1,$2) as value",[amount,product==='premium'?'Стэйси тебя знает':'Стэйси тебя помнит']):'';
 const terms=await scalar(db,'select to_jsonb(t) as value from billing_terms_versions t limit 1');
 const o=await scalar(db,'select create_billing_checkout($1,$2,$3,$4,$5,$6,$7,$8) as value',[uid,product,key,'StaySee_AI',voice,terms.offer_hash,recurring,terms.fiscal_text]);
 await scalar(db,'select confirm_billing_live_order($1,$2) as value',[o.id,o.amount_kopecks]);return o;
}
const refund=(db,o,changes={})=>scalar(db,'select record_full_manual_billing_refund($1,$2,$3,$4,$5) as value',[o.id,Object.hasOwn(changes,'owner')?changes.owner:uid,changes.invoice??String(o.invoice_id),changes.amount??o.amount_kopecks,changes.reference??'owner-confirmed-refund-0001']);
const usage=db=>scalar(db,'select to_jsonb(u) as value from user_usage_tiers u where user_id=$1',[uid]);

test('legacy paid plans fail closed to reconciliation instead of recording a refund while leaving access intact',async()=>{
 const db=await database();try{
  const o=await scalar(db,"select create_billing_live_order($1,'basic',$2,'StaySee_AI') as value",[uid,keys[0]]);
  await scalar(db,'select confirm_billing_live_order($1,$2) as value',[o.id,o.amount_kopecks]);
  await assert.rejects(refund(db,o),/refund_requires_access_reconciliation/);
  assert.equal(await scalar(db,'select count(*)::int as value from billing_manual_refunds'),0);
  assert.equal((await usage(db)).tier,'basic');
 }finally{await db.close();}
});

test('refund preserves terminal failed renewal fence against a late child callback',async()=>{
 const db=await database();try{
  const o=await buy(db);
  await db.exec("UPDATE user_usage_tiers SET paid_access_until=clock_timestamp()-interval '1 second' WHERE access_source='purchase'; UPDATE billing_subscriptions SET paid_until=(SELECT paid_access_until FROM user_usage_tiers WHERE user_id=billing_subscriptions.user_id),next_charge_at=(SELECT paid_access_until FROM user_usage_tiers WHERE user_id=billing_subscriptions.user_id)");
  const s=await scalar(db,'select to_jsonb(s) as value from billing_subscriptions s where last_order_id=$1',[o.id]);
  const child=await scalar(db,'select prepare_billing_renewal($1) as value',[s.id]);
  await scalar(db,"select mark_billing_dispatch($1,'failed') as value",[child.id]);
  await refund(db,o);
  assert.equal(await scalar(db,'select status as value from billing_subscriptions where id=$1',[s.id]),'failed');
  const late=await scalar(db,'select confirm_billing_live_order($1,$2) as value',[child.id,child.amount_kopecks]);
  assert.equal(late.status,'paid_unfulfilled');assert.equal((await usage(db)).tier,'free');
 }finally{await db.close();}
});

test('refund of never granted plan does not fabricate a paid-until date',async()=>{
 const db=await database();try{
  const terms=await scalar(db,'select to_jsonb(t) as value from billing_terms_versions t limit 1');
  const o=await scalar(db,'select create_billing_checkout($1,$2,$3,$4,false,$5,$6,$7) as value',[uid,'basic',keys[0],'StaySee_AI',terms.offer_hash,await scalar(db,"select billing_recurring_consent(249000,'Стэйси тебя помнит') as value"),terms.fiscal_text]);
  await db.query("UPDATE billing_subscriptions SET status='failed',last_order_id=$1 WHERE user_id=$2",[o.id,uid]);
  assert.equal((await scalar(db,'select confirm_billing_live_order($1,$2) as value',[o.id,o.amount_kopecks])).status,'paid_unfulfilled');
  await refund(db,o);
  assert.equal(await scalar(db,'select paid_until as value from billing_subscriptions where user_id=$1',[uid]),null);
 }finally{await db.close();}
});

test('full current subscription refund forfeits trial, keeps separately bought messages and cannot be regranted by callback',async()=>{
 const db=await database();try{
  await buy(db,'pack100');const o=await buy(db,'basic',keys[1]);
  assert.equal((await refund(db,o)).accessRevoked,true);
  const u=await usage(db);assert.equal(u.tier,'free');assert.ok(u.first_real_purchase_at);assert.ok(u.period_requests_used>=30);
  assert.equal(await scalar(db,'select messages_left as value from message_packs where user_id=$1',[uid]),100);
  const s=await scalar(db,'select to_jsonb(s) as value from billing_subscriptions s where last_order_id=$1',[o.id]);
  assert.equal(s.auto_renew,false);assert.equal(s.next_charge_at,null);assert.ok(Date.parse(s.paid_until)<=Date.now());
  assert.equal((await refund(db,o)).duplicate,true);
  assert.equal((await scalar(db,'select confirm_billing_live_order($1,$2) as value',[o.id,o.amount_kopecks])).duplicate,true);
  assert.equal((await usage(db)).tier,'free');assert.equal(await scalar(db,'select count(*)::int as value from billing_manual_refunds'),1);
 }finally{await db.close();}
});

test('wrong amount, invoice, owner and a second reference fail closed',async()=>{
 const db=await database();try{
  const o=await buy(db);
  for(const changes of [{amount:1},{owner:other},{invoice:'2000000099999'}])await assert.rejects(refund(db,o,changes),/refund_(amount|owner|invoice)_mismatch/);
  assert.equal((await usage(db)).tier,'basic');await refund(db,o);
  await assert.rejects(refund(db,o,{reference:'owner-confirmed-refund-0002'}),/refund_already_recorded/);
 }finally{await db.close();}
});

test('a refund of an old plan does not revoke a later upgrade',async()=>{
 const db=await database();try{
  const old=await buy(db);await buy(db,'premium',keys[1]);const before=await usage(db);
  assert.equal((await refund(db,old)).accessRevoked,false);assert.deepEqual(await usage(db),before);
  assert.equal(await scalar(db,"select count(*)::int as value from billing_subscriptions where plan_id='premium' and auto_renew"),1);
 }finally{await db.close();}
});

test('a manual unlimited grant is not overwritten by an old purchase refund',async()=>{
 const db=await database();try{
  const o=await buy(db);await db.query("UPDATE user_usage_tiers SET tier='premium',access_source='manual',paid_access_until=NULL,unlimited_usage=true WHERE user_id=$1",[uid]);const before=await usage(db);
  assert.equal((await refund(db,o)).accessRevoked,false);assert.deepEqual(await usage(db),before);
 }finally{await db.close();}
});

test('full pack refund voids only the refunded pack and leaves a second pack intact',async()=>{
 const db=await database();try{
  const old=await buy(db,'pack100');await buy(db,'pack100',keys[1]);await refund(db,old);
  assert.equal(await scalar(db,'select sum(messages_left)::int as value from message_packs where voided_at is null'),100);
  assert.equal(await scalar(db,'select count(*)::int as value from message_packs where voided_at is not null'),1);
 }finally{await db.close();}
});

test('full bundled subscription refund also voids its own voice pack only',async()=>{
 const db=await database();try{
  const o=await buy(db,'basic',keys[0],true);await refund(db,o);
  assert.equal(await scalar(db,'select count(*)::int as value from voice_packs where voided_at is not null'),1);
 }finally{await db.close();}
});

test('refund function and journal are unavailable to every HTTP and billing-worker role',async()=>{
 const db=await database();try{
  const o=await buy(db);
  for(const role of ['anon','authenticated','service_role','staysee_billing_worker']){
   await db.exec('SET ROLE '+role);
   await assert.rejects(refund(db,o),/permission denied/);
   await assert.rejects(db.exec('SELECT * FROM billing_manual_refunds'),/permission denied/);
   await db.exec('RESET ROLE');
  }
 }finally{await db.close();}
});

test('only a verified admin forwarded by the service API can record a full refund, with one audit row',async()=>{
 const db=await database();try{
  const o=await buy(db);await db.query('INSERT INTO admin_users VALUES($1)',[other]);
  await db.exec('SET ROLE service_role');
  await assert.rejects(scalar(db,'select admin_record_full_billing_refund($1,$2,$3,$4,$5,$6) as value',[uid,o.id,uid,String(o.invoice_id),o.amount_kopecks,keys[2]]),/not_admin/);
  const args=[other,o.id,uid,String(o.invoice_id),o.amount_kopecks,keys[2]];
  assert.equal((await scalar(db,'select admin_record_full_billing_refund($1,$2,$3,$4,$5,$6) as value',args)).recorded,true);
  assert.equal((await scalar(db,'select admin_record_full_billing_refund($1,$2,$3,$4,$5,$6) as value',args)).duplicate,true);
  await db.exec('RESET ROLE');assert.equal(await scalar(db,'select count(*)::int as value from admin_audit_log'),1);
 }finally{await db.close();}
});

test('admin order list binds refunded state to the exact invoice and excludes unverified users',async()=>{
 const db=await database();try{
  const o=await buy(db);await refund(db,o);await db.query('INSERT INTO admin_users VALUES($1)',[other]);
  await db.exec('SET ROLE service_role');await assert.rejects(scalar(db,'select admin_billing_orders($1,$2,$3,$4) as value',[uid,'',50,0]),/not_admin/);
  const list=await scalar(db,'select admin_billing_orders($1,$2,$3,$4) as value',[other,String(o.invoice_id),50,0]);
  assert.equal(list.total,1);assert.equal(list.rows[0].order_id,o.id);assert.ok(list.rows[0].refunded_at);
  await db.exec('RESET ROLE');await db.exec('SET ROLE authenticated');await assert.rejects(db.exec('SELECT admin_billing_orders(NULL,NULL,50,0)'),/permission denied/);
 }finally{await db.close();}
});

test('confirmed refund remains recordable after account deletion without changing another account',async()=>{
 const db=await database();try{
  const o=await buy(db);await db.query('DELETE FROM auth.users WHERE id=$1',[uid]);
  assert.equal((await refund(db,o,{owner:null})).recorded,true);
 }finally{await db.close();}
});
