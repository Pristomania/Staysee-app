import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {recurringDatabase,uid,scalar} from './lib/recurring-billing-test-db.mjs';
import {dispatchBillingRenewal,listBillingRenewals} from '../supabase/functions/_shared/robokassaBillingWorker.ts';

async function setup(){
 const db=await recurringDatabase();
 await db.exec('ALTER TABLE auth.users ENABLE ROW LEVEL SECURITY');
 await db.exec(readFileSync(new URL('../supabase/migrations/20261205020000_174_billing_mail_recipient_policy.sql',import.meta.url),'utf8'));
 const terms=(await db.query('SELECT * FROM billing_terms_versions LIMIT 1')).rows[0];
 const consent=await scalar(db,"SELECT billing_recurring_consent(249000,'Стэйси тебя помнит') AS value");
 const first=await scalar(db,"SELECT create_billing_checkout($1,'basic','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','StaySee_AI',false,$2,$3,$4) AS value",[uid,terms.offer_hash,consent,terms.fiscal_text]);
 await scalar(db,'SELECT confirm_billing_live_order($1,$2) AS value',[first.id,first.amount_kopecks]);
 await db.query("UPDATE user_usage_tiers SET paid_access_until=clock_timestamp()-interval '1 second' WHERE user_id=$1",[uid]);
 await db.exec('UPDATE billing_subscriptions SET paid_until=(SELECT paid_access_until FROM user_usage_tiers WHERE user_id=billing_subscriptions.user_id),next_charge_at=(SELECT paid_access_until FROM user_usage_tiers WHERE user_id=billing_subscriptions.user_id)');
 return {db,first,id:await scalar(db,'SELECT id AS value FROM billing_subscriptions LIMIT 1')};
}
test('ordinary due renewal is discoverable by actual worker under auth RLS without leased mail',async()=>{
 const {db,id}=await setup();try{
  await db.exec('SET ROLE staysee_billing_worker');
  assert.deepEqual((await db.query('SELECT id,email FROM auth.users')).rows,[],'no blanket auth visibility');
  assert.deepEqual(await listBillingRenewals(db),[id]);
 }finally{await db.close();}
});
const email=async(db:Awaited<ReturnType<typeof recurringDatabase>>,id:string)=>{
 await db.exec('SET ROLE staysee_billing_worker');
 try{return await scalar(db,'SELECT public.billing_renewal_dispatch_email($1) AS value',[id]);}
 finally{await db.exec('RESET ROLE');}
};
test('recipient is hidden for future, cancelled, inactive, deleted or unmatched entitlements',async()=>{
 const {db,id}=await setup();try{
  assert.equal(await email(db,id),'fictional@example.invalid');
  const mutations=[
   "UPDATE billing_subscriptions SET next_charge_at=clock_timestamp()+interval '1 day'",
   'UPDATE billing_subscriptions SET auto_renew=false',
   "UPDATE billing_subscriptions SET status='cancelled'",
   "UPDATE profiles SET room_deletion_requested_at=clock_timestamp()",
   'UPDATE user_usage_tiers SET is_suspended=true',
   'UPDATE user_usage_tiers SET unlimited_usage=true',
   "UPDATE user_usage_tiers SET access_source='manual',paid_access_until=NULL",
   "UPDATE user_usage_tiers SET paid_access_until=paid_access_until+interval '1 second'",
   "UPDATE user_usage_tiers SET tier='premium'",
   'UPDATE billing_live_settings SET recurring_enabled=false',
   "UPDATE billing_subscriptions SET parent_invoice_id='999999999999999'",
  ];
  for(const sql of mutations){
   await db.exec('BEGIN');await db.exec(sql);
   assert.equal(await email(db,id),null,sql);await db.exec('ROLLBACK');
  }
  assert.equal(await email(db,'00000000-0000-0000-0000-000000000000'),null);
  await db.exec("UPDATE user_usage_tiers SET tier='free'");
  assert.equal(await email(db,id),'fictional@example.invalid','expired matching paid access remains renewable after expiry housekeeping');
 }finally{await db.close();}
});
test('public roles cannot resolve recipients and worker still cannot read passwords or unrelated auth rows',async()=>{
 const {db,id}=await setup();try{
  for(const role of ['anon','authenticated','service_role']){
   await db.exec('SET ROLE '+role);
   await assert.rejects(db.query('SELECT public.billing_renewal_dispatch_email($1)',[id]),/permission denied/);
   await db.exec('RESET ROLE');
  }
  await db.exec("ALTER TABLE auth.users ADD COLUMN encrypted_password text DEFAULT 'fictional-hash'; SET ROLE staysee_billing_worker");
  assert.deepEqual((await db.query('SELECT id,email FROM auth.users')).rows,[]);
  await assert.rejects(db.query('SELECT encrypted_password FROM auth.users'),/permission denied/);
  await assert.rejects(db.query("UPDATE auth.users SET email='not-allowed@example.invalid'"),/permission denied/);
 }finally{await db.close();}
});
test('ordinary dispatch under RLS resolves recipient once and cannot resend an uncertain attempt',async()=>{
 const {db,id}=await setup();let sent=0;try{
  await db.exec('SET ROLE staysee_billing_worker');
  const send=async(_url:string,init:RequestInit)=>{sent++;const form=new URLSearchParams(String(init.body));
   assert.equal(form.get('Email'),'fictional@example.invalid');assert.equal(form.get('OutSum'),'2490.00');throw Error('fictional timeout');};
  const config={enabled:true,merchantLogin:'StaySee_AI',password1:'fixture-one'};
  assert.equal(await dispatchBillingRenewal(db,id,config,send),'unknown');
  assert.deepEqual(await listBillingRenewals(db),[]);
  assert.equal(await dispatchBillingRenewal(db,id,config,send),'nothing_due');assert.equal(sent,1);
 }finally{await db.close();}
});
