import assert from 'node:assert/strict';import test from 'node:test';
import {recurringDatabase,uid,scalar} from './lib/recurring-billing-test-db.mjs';
import {dispatchBillingRenewal,drainBillingNotifications,listBillingRenewals} from '../supabase/functions/_shared/robokassaBillingWorker.ts';
const config={enabled:true,merchantLogin:'StaySee_AI',password1:'fixture-one'};
async function setup(){const db=await recurringDatabase();
 const text=await scalar(db,"select billing_recurring_consent(249000,'Стэйси тебя помнит') as value");
 const fiscal=await scalar(db,'select fiscal_text as value from billing_terms_versions limit 1');
 const first=await scalar(db,"select create_billing_checkout($1,'basic','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','StaySee_AI',true,'29d9b30f3a8579adc85c540098e5b1a88d9e371adbe569de2944f920dcc33efe',$2,$3) as value",[uid,text,fiscal]);
 await scalar(db,'select confirm_billing_live_order($1,$2) as value',[first.id,first.amount_kopecks]);
 await db.query("UPDATE user_usage_tiers SET paid_access_until=clock_timestamp()-interval '1 second' WHERE user_id=$1",[uid]);
 await db.exec('UPDATE billing_subscriptions SET paid_until=(SELECT paid_access_until FROM user_usage_tiers WHERE user_id=billing_subscriptions.user_id),next_charge_at=(SELECT paid_access_until FROM user_usage_tiers WHERE user_id=billing_subscriptions.user_id)');
 return {db,first,subscriptionId:await scalar(db,'select id as value from billing_subscriptions limit 1')};
}
test('real SQL worker sends once, transport loss stays pending and rerun never resends',async()=>{
 const {db,first,subscriptionId}=await setup();let sent=0;
 try{
 const send=async(url:string,init:RequestInit)=>{sent++;assert.equal(url,'https://auth.robokassa.ru/Merchant/Recurring');const form=new URLSearchParams(String(init.body));assert.equal(form.get('PreviousInvoiceID'),String(first.invoice_id));assert.equal(form.get('OutSum'),'2490.00');throw Error('fixture connection reset');};
 assert.equal(await dispatchBillingRenewal(db,subscriptionId,config,send),'unknown');assert.equal(await dispatchBillingRenewal(db,subscriptionId,config,send),'nothing_due');assert.equal(sent,1);
 assert.equal(await scalar(db,"select count(*)::int as value from billing_live_orders where status='applied'"),1);
 assert.equal(await scalar(db,"select count(*)::int as value from billing_notification_outbox where event='renewal_unknown'"),2);
 assert.deepEqual(await listBillingRenewals(db),[],'an unresolved old attempt must not occupy the limited scheduler batch');
 }finally{await db.close();}
});
test('provider OK is not payment and callback arriving before HTTP return is never regressed',async()=>{
 const {db,subscriptionId}=await setup();try{
 const send=async(_url:string,init:RequestInit)=>{const invoice=new URLSearchParams(String(init.body)).get('InvoiceID');
 const order=await scalar(db,'select id as value from billing_live_orders where invoice_id=$1',[invoice]);
 await scalar(db,'select confirm_billing_live_order($1,249000) as value',[order]);return new Response('OK'+invoice);};
 assert.equal(await dispatchBillingRenewal(db,subscriptionId,config,send),'accepted');
 assert.equal(await scalar(db,"select count(*)::int as value from billing_live_orders where status='applied'"),2);
 assert.equal(await scalar(db,'select count(*)::int as value from voice_packs'),1);
 }finally{await db.close();}
});
test('notification crash retries only the undelivered channel, never acknowledges a thrown send',async()=>{
 const {db,subscriptionId}=await setup();try{
  await dispatchBillingRenewal(db,subscriptionId,config,async()=>{throw Error('fixture unavailable');});
  const sent:string[]=[];await drainBillingNotifications(db,async row=>{sent.push(String(row.channel));if(row.channel==='owner_telegram')throw Error('fixture Telegram down');return true;});
  assert.deepEqual(sent.sort(),['owner_email','owner_telegram']);
  assert.equal(await scalar(db,"select count(*)::int as value from billing_notification_outbox where delivered_at is not null"),1);
  await db.exec("update billing_notification_outbox set available_at=clock_timestamp()-interval '1 second' where delivered_at is null");
  const again:string[]=[];await drainBillingNotifications(db,async row=>{again.push(String(row.channel));return true;});assert.deepEqual(again,['owner_telegram']);
 }finally{await db.close();}
});
test('manual entitlement committed after reservation is a known no-send, not a forever unknown payment',async()=>{
 const {db,subscriptionId}=await setup();let changed=false,sent=0;
 try{
  const session={query:async(sql:string,args:unknown[]=[])=>{const result=await db.query(sql,args);if(sql.includes('prepare_billing_renewal')&&!changed){changed=true;await db.query("update user_usage_tiers set tier='premium',unlimited_usage=true,access_source='manual',paid_access_until=null where user_id=$1",[uid]);}return result;}};
  assert.equal(await dispatchBillingRenewal(session,subscriptionId,config,async()=>{sent++;return new Response('OK');}),'not_sent');assert.equal(sent,0);
  assert.equal(await scalar(db,"select dispatch_state as value from billing_checkout_details where phase='renewal'"),'not_sent');
 }finally{await db.close();}
});
test('preparation SQL failure is observable and never pretends that a charge was attempted',async()=>{
 const {db,subscriptionId}=await setup();try{
  const session={query:async(sql:string,args:unknown[]=[])=>{if(sql.includes('prepare_billing_renewal'))throw Error('fixture SQL rollback');return db.query(sql,args);}};
  await assert.rejects(dispatchBillingRenewal(session,subscriptionId,config,async()=>{throw Error('must not send');}),/billing_prepare_failed/);
  assert.equal(await scalar(db,'select count(*)::int as value from billing_live_orders'),1);
 }finally{await db.close();}
});
