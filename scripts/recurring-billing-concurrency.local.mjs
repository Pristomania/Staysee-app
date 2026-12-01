// Explicit local-only acceptance. Never reads .env, production credentials or external database URLs.
// Run: node --import tsx --test scripts/recurring-billing-concurrency.local.mjs
// Requires the disposable Docker fixture documented in docs/robokassa-recurring-backend/README.md.
import assert from 'node:assert/strict';import test from 'node:test';import postgres from 'postgres';
import {recurringDatabase,uid} from './lib/recurring-billing-test-db.mjs';
import {dispatchBillingRenewal} from '../supabase/functions/_shared/robokassaBillingWorker.ts';
const options={max:1,prepare:false,connect_timeout:3};
const admin=postgres('postgres://postgres:local-fixture-only@127.0.0.1:55439/recurring_fixture',options);
const name='billing136_'+Date.now();assert.match(name,/^billing136_[0-9]+$/);
await admin.unsafe(`CREATE DATABASE "${name}" TEMPLATE template0`);
const make=()=>postgres(`postgres://postgres:local-fixture-only@127.0.0.1:55439/${name}`,options);
const setup=make(),worker1=make(),worker2=make(),canceller=make();
const adapter=sql=>({query:async(text,args=[])=>({rows:await sql.unsafe(text,args)}),exec:async text=>{const safe=text.replace('CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;','');await sql.unsafe(safe);},close:async()=>{}});
const val=async(sql,text,args=[])=> (await sql.unsafe(text,args))[0].value;
try{
 await recurringDatabase(adapter(setup));
 const text=await val(setup,"SELECT billing_recurring_consent(249000,'Стэйси тебя помнит') AS value"),fiscal=await val(setup,'SELECT fiscal_text AS value FROM billing_terms_versions LIMIT 1');
 const first=await val(setup,"SELECT create_billing_checkout($1,'basic','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','StaySee_AI',true,'29d9b30f3a8579adc85c540098e5b1a88d9e371adbe569de2944f920dcc33efe',$2,$3) AS value",[uid,text,fiscal]);
 await val(setup,'SELECT confirm_billing_live_order($1,$2) AS value',[first.id,first.amount_kopecks]);
 await setup.unsafe("UPDATE user_usage_tiers SET paid_access_until=clock_timestamp()-interval '1 second' WHERE user_id=$1",[uid]);
 await setup.unsafe('UPDATE billing_subscriptions SET paid_until=(SELECT paid_access_until FROM user_usage_tiers WHERE user_id=billing_subscriptions.user_id),next_charge_at=(SELECT paid_access_until FROM user_usage_tiers WHERE user_id=billing_subscriptions.user_id)');
 const sid=await val(setup,'SELECT id AS value FROM billing_subscriptions LIMIT 1');
 // PostgreSQL17 grants CREATEROLE creators ADMIN but not SET automatically; deployment provisions membership too.
 await setup.unsafe('GRANT staysee_billing_worker TO postgres WITH SET TRUE');
 await worker1.unsafe('SET ROLE staysee_billing_worker');await worker2.unsafe('SET ROLE staysee_billing_worker');
 await test('dedicated worker role cannot read conversations, grant access or write orders directly',async()=>{
  await assert.rejects(worker1.unsafe('SELECT content FROM messages'),/permission denied/);
  await assert.rejects(worker1.unsafe('SELECT confirm_billing_live_order($1,249000)',[first.id]),/permission denied/);
  await assert.rejects(worker1.unsafe("UPDATE billing_live_orders SET status='applied'"),/permission denied/);
 });
 await test('two real SQL sessions send once; cancellation waits on advisory lock; callback does not deadlock',async()=>{
  let release,entered;const atSend=new Promise(r=>{entered=r;}),hold=new Promise(r=>{release=r;});let sent=0;
  const config={enabled:true,merchantLogin:'StaySee_AI',password1:'fixture-one'};
  const send=async(_url,init)=>{sent++;const invoice=new URLSearchParams(String(init.body)).get('InvoiceID');entered();await hold;
   // Callback uses a third physical connection while worker keeps its advisory lock. Must finish immediately.
   const order=await val(setup,'SELECT id AS value FROM billing_live_orders WHERE invoice_id=$1',[invoice]);
   await val(setup,'SELECT confirm_billing_live_order($1,249000) AS value',[order]);return new Response('OK'+invoice);
  };
  const running=dispatchBillingRenewal(adapter(worker1),sid,config,send);await atSend;
  try{
   assert.equal(await dispatchBillingRenewal(adapter(worker2),sid,config,send),'busy');
   await canceller.unsafe("SELECT set_config('request.jwt.claim.sub',$1,false)",[uid]);await canceller.unsafe('SET ROLE authenticated');
   let cancelled=false;const cancel=canceller.unsafe('SELECT cancel_my_subscription($1) AS value',[sid]).then(rows=>{cancelled=true;return rows[0].value;});
   const end=Date.now()+3000;let waiting=false;
   while(Date.now()<end){waiting=(await setup.unsafe("SELECT count(*)::int AS n FROM pg_stat_activity WHERE wait_event='advisory'"))[0].n>0;if(waiting)break;await new Promise(r=>setTimeout(r,25));}
   assert.equal(waiting,true,'cancellation must actually be waiting on the worker session lock');assert.equal(cancelled,false);
   release();assert.equal(await running,'accepted');assert.equal((await cancel).autoRenew,false);assert.equal(sent,1);
   assert.equal(await dispatchBillingRenewal(adapter(worker2),sid,config,send),'nothing_due');
   assert.equal(await val(setup,"SELECT count(*)::int AS value FROM billing_live_orders WHERE status='applied'"),2);
   assert.equal(await val(setup,'SELECT count(*)::int AS value FROM voice_packs'),1);
  }finally{release();await running;}
 });
}finally{
 await Promise.all([setup,worker1,worker2,canceller].map(p=>p.end({timeout:1})));
 await admin.unsafe(`DROP DATABASE "${name}" WITH (FORCE)`);await admin.end({timeout:1});
}
