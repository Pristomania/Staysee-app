import assert from 'node:assert/strict';
import test from 'node:test';
import {existsSync} from 'node:fs';
import {recurringDatabase,uid,other,rpc,scalar} from './lib/recurring-billing-test-db.mjs';
const HASH='29d9b30f3a8579adc85c540098e5b1a88d9e371adbe569de2944f920dcc33efe';
const KEY='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const TEXT='Даю согласие на автоматические списания: 2 490 ₽ каждые 30 дней за тариф «Стэйси тебя помнит» с банковской карты, которой плачу сейчас, пока не отключу подписку. Принимаю условия оферты.';
const FISCAL='При получении успешной оплаты сумма учитывается как реализация, и на оплату оформляется один чек «Полный расчёт». Нажимая «Перейти к оплате», вы соглашаетесь с этим порядком. Он не ограничивает право на возврат и нашу обязанность обеспечивать оплаченный доступ.';
// First RED must reach the absent RPC rather than fail on a missing fixture/migration file.
async function database(){return recurringDatabase(undefined,existsSync(new URL('../supabase/migrations/20261201130000_136_recurring_billing.sql',import.meta.url)));}
const buy=(db,changes={})=>scalar(db,'select create_billing_checkout($1,$2,$3,$4,$5,$6,$7,$8) as value',
 [uid,changes.product??'basic',changes.key??KEY,'StaySee_AI',changes.voice??false,changes.hash??HASH,changes.text??TEXT,changes.fiscal??FISCAL]);
const confirm=(db,o,amount=o.amount_kopecks)=>scalar(db,'select confirm_billing_live_order($1,$2) as value',[o.id,amount]);
const row=(db,table,id=uid)=>scalar(db,`select to_jsonb(t) as value from ${table} t where ${table==='billing_subscriptions'?'user_id':'user_id'}=$1 order by ${table==='billing_subscriptions'?'created_at':'user_id'} desc limit 1`,[id]);
const due=async db=>{await db.exec("UPDATE user_usage_tiers SET paid_access_until=clock_timestamp()-interval '1 second' WHERE access_source='purchase'; UPDATE billing_subscriptions SET paid_until=(SELECT paid_access_until FROM user_usage_tiers WHERE user_id=billing_subscriptions.user_id),next_charge_at=(SELECT paid_access_until FROM user_usage_tiers WHERE user_id=billing_subscriptions.user_id)");return row(db,'billing_subscriptions');};
const prepare=(db,s)=>scalar(db,'select prepare_billing_renewal($1) as value',[s.id]);

test('checkout stores immutable consent and two-line receipt without granting anything',async()=>{
 const db=await database();try{
  const o=await buy(db,{voice:true}); assert.equal(o.amount_kopecks,288000);
  const receipt=JSON.parse(o.receipt_json);assert.equal(receipt.sno,'usn_income');assert.equal(receipt.items.length,2);
  assert.deepEqual(receipt.items.map(i=>[i.sum,i.payment_method,i.payment_object,i.tax]),[[2490,'full_payment','service','none'],[390,'full_payment','service','none']]);
  const consent=await row(db,'billing_subscriptions');assert.equal(consent.recurring_text,TEXT);assert.equal(consent.offer_hash,HASH);assert.equal(consent.status,'pending');
  assert.equal((await row(db,'user_usage_tiers')).tier,'free');
  assert.equal((await buy(db,{voice:true})).id,o.id);
  await assert.rejects(buy(db),/idempotency_conflict/);
  await db.exec("UPDATE billing_product_prices SET amount_kopecks=259000 WHERE product_id='basic'");
  assert.equal((await buy(db,{voice:true})).receipt_json,o.receipt_json);
 }finally{await db.close();}
});
test('disabled creation, future offer and tampered consent are rejected server-side',async()=>{
 const db=await database();try{
  await db.exec('UPDATE billing_live_settings SET create_enabled=false');await assert.rejects(buy(db),/live_creation_disabled/);
  await db.exec("UPDATE billing_live_settings SET create_enabled=true; UPDATE billing_terms_versions SET effective_at=clock_timestamp()+interval '1 day'");await assert.rejects(buy(db),/terms_not_effective/);
  await db.exec("UPDATE billing_terms_versions SET effective_at=clock_timestamp()-interval '1 day'");
  await assert.rejects(buy(db,{text:'agreed'}),/consent_mismatch/);await assert.rejects(buy(db,{fiscal:'yes'}),/consent_mismatch/);await assert.rejects(buy(db,{hash:'0'.repeat(64)}),/terms_not_effective/);
 }finally{await db.close();}
});
test('paid combo is atomic, duplicate confirmation grants once and cancellation preserves access',async()=>{
 const db=await database();try{
  const o=await buy(db,{voice:true});await assert.rejects(confirm(db,o,1),/amount_mismatch/);
  assert.equal((await confirm(db,o)).status,'applied');
  const usage=await row(db,'user_usage_tiers');assert.equal(usage.tier,'basic');assert.equal(usage.period_requests_used,0);
  const s=await row(db,'billing_subscriptions');assert.equal(s.status,'active');assert.equal(s.parent_invoice_id,String(o.invoice_id));
  assert.equal(s.paid_until,usage.paid_access_until);
  assert.equal((await confirm(db,o)).duplicate,true);
  assert.equal(await scalar(db,'select count(*)::int as value from voice_packs'),1);
  await assert.rejects(rpc(db,'cancel_my_subscription',[s.id],other),/subscription_not_found/);
  assert.equal((await rpc(db,'cancel_my_subscription',[s.id])).autoRenew,false);
  assert.equal((await row(db,'user_usage_tiers')).paid_access_until,usage.paid_access_until);
  await rpc(db,'cancel_my_subscription',[s.id]);await confirm(db,o);
  assert.equal((await row(db,'billing_subscriptions')).auto_renew,false);
 }finally{await db.close();}
});
test('withdrawal before first payment does not get re-enabled by late callback',async()=>{
 const db=await database();try{
  const o=await buy(db);const s=await row(db,'billing_subscriptions');await rpc(db,'cancel_my_subscription',[s.id]);
  assert.equal((await confirm(db,o)).status,'applied');assert.equal((await row(db,'billing_subscriptions')).auto_renew,false);
  assert.equal((await row(db,'user_usage_tiers')).tier,'basic');
 }finally{await db.close();}
});
test('bundle grant failure rolls back plan and records money for manual resolution',async()=>{
 const db=await database();try{
  const o=await buy(db,{voice:true});await db.exec("CREATE OR REPLACE FUNCTION grant_voice_pack(p_user_id uuid,p_payment_ref text,p_seconds integer DEFAULT 3600) RETURNS jsonb LANGUAGE plpgsql AS $$BEGIN RAISE EXCEPTION 'fixture failure'; END$$;");
  assert.deepEqual(await confirm(db,o),{status:'paid_unfulfilled',duplicate:false,reason:'fulfillment_failed'});
  assert.equal((await row(db,'user_usage_tiers')).tier,'free');assert.equal(await scalar(db,'select count(*)::int as value from voice_packs'),0);
  assert.equal(await scalar(db,"select count(*)::int as value from billing_notification_outbox where event='paid_unfulfilled'"),2);
 }finally{await db.close();}
});
test('packs are one-time, suspension/deletion stop subscriptions, guests cannot read or cancel',async()=>{
 const db=await database();try{
  const p=await buy(db,{product:'pack100',text:''});assert.equal(p.subscription_id,null);await confirm(db,p);
  assert.equal((await row(db,'user_usage_tiers')).period_requests_used,17);
  const o=await buy(db,{key:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'});await confirm(db,o);
  await db.query('UPDATE profiles SET room_deletion_requested_at=clock_timestamp() WHERE id=$1',[uid]);
  assert.equal((await row(db,'billing_subscriptions')).auto_renew,false);
  await db.exec('SET ROLE anon');await assert.rejects(db.exec('SELECT get_my_subscription()'),/permission denied/);await db.exec('RESET ROLE');
  await db.exec('SET ROLE authenticated');await assert.rejects(db.exec('SELECT * FROM billing_subscriptions'),/permission denied/);await db.exec('RESET ROLE');
 }finally{await db.close();}
});
test('one committed attempt per due period, first parent invoice and no bundled voice in renewal',async()=>{
 const db=await database();try{
  const first=await buy(db,{voice:true});await confirm(db,first);let s=await row(db,'billing_subscriptions');
  assert.equal(await prepare(db,s),null);s=await due(db);const renewal=await prepare(db,s);
  assert.equal(renewal.amount_kopecks,249000);assert.equal(renewal.parent_invoice_id,String(first.invoice_id));assert.equal(renewal.add_voice,false);assert.equal(renewal.phase,'renewal');
  assert.equal(JSON.parse(renewal.receipt_json).items.length,1);assert.equal(await prepare(db,s),null);
  await scalar(db,"select mark_billing_dispatch($1,'unknown') as value",[renewal.id]);assert.equal(await prepare(db,s),null);
  assert.equal((await confirm(db,renewal)).status,'applied');assert.equal(await scalar(db,'select count(*)::int as value from voice_packs'),1);
  assert.equal((await row(db,'billing_subscriptions')).parent_invoice_id,String(first.invoice_id));
 }finally{await db.close();}
});
test('cancelled due subscription cannot dispatch and already initiated payment settles without resurrecting renewal',async()=>{
 const db=await database();try{
  const first=await buy(db);await confirm(db,first);const s=await due(db);const renewal=await prepare(db,s);
  await rpc(db,'cancel_my_subscription',[s.id]);assert.equal(await prepare(db,s),null);
  assert.equal((await confirm(db,renewal)).status,'applied');assert.equal((await row(db,'billing_subscriptions')).auto_renew,false);
 }finally{await db.close();}
});
test('higher price requires real notice delivery and ten days, each notification channel is leased independently',async()=>{
 const db=await database();try{
  await confirm(db,await buy(db));const s=await due(db);await db.exec("UPDATE billing_product_prices SET amount_kopecks=259000 WHERE product_id='basic'");
  assert.equal(await prepare(db,s),null);
  const n=await scalar(db,"select claim_billing_notification() as value");assert.equal(n.channel,'customer_email');assert.equal(n.event,'price_change');
  await scalar(db,'select finish_billing_notification($1,$2,true) as value',[n.id,n.lease_token]);assert.equal(await prepare(db,s),null);
  await db.exec("UPDATE billing_price_notices SET delivered_at=clock_timestamp()-interval '10 days 1 second'");
  const o=await prepare(db,s);assert.equal(o.amount_kopecks,259000);
  await scalar(db,"select mark_billing_dispatch($1,'unknown') as value",[o.id]);
  const a=await scalar(db,'select claim_billing_notification() as value'),b=await scalar(db,'select claim_billing_notification() as value');
  assert.notEqual(a.channel,b.channel);await scalar(db,'select finish_billing_notification($1,$2,true) as value',[a.id,a.lease_token]);await scalar(db,'select finish_billing_notification($1,$2,false) as value',[b.id,b.lease_token]);
  assert.equal(await scalar(db,"select count(*)::int as value from billing_notification_outbox where event='renewal_unknown' and delivered_at is not null"),1);
 }finally{await db.close();}
});
test('deleted account cannot reopen a stored checkout, helpers remain closed to client roles',async()=>{
 const db=await database();try{
  await buy(db);await db.query('UPDATE profiles SET room_deletion_requested_at=clock_timestamp() WHERE id=$1',[uid]);
  await assert.rejects(buy(db),/account_inactive/);
  await db.exec('SET ROLE authenticated');await assert.rejects(db.exec("SELECT billing_confirm_legacy('11111111-1111-4111-8111-111111111111',249000)"),/permission denied/);await db.exec('RESET ROLE');
 }finally{await db.close();}
});
test('unresolved renewal blocks another plan checkout, final failure permits a new explicit purchase',async()=>{
 const db=await database();try{
  await confirm(db,await buy(db));const s=await due(db);const renewal=await prepare(db,s);
  await db.query("UPDATE billing_live_orders SET expires_at=clock_timestamp()-interval '1 second' WHERE id=$1",[renewal.id]);
  const second={key:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'};
  await assert.rejects(buy(db,second),/renewal_not_resolved/);
  await scalar(db,'select record_billing_provider_state($1,60) as value',[renewal.id]);
  const o=await buy(db,second);assert.equal((await confirm(db,o)).status,'applied');
  assert.equal((await confirm(db,renewal)).reason,'renewal_conflict');assert.equal((await row(db,'user_usage_tiers')).paid_access_until,(await row(db,'billing_subscriptions')).paid_until);
 }finally{await db.close();}
});
test('support cancellation is service-only and preserves the paid period',async()=>{
 const db=await database();try{
  await confirm(db,await buy(db));const s=await row(db,'billing_subscriptions'),before=(await row(db,'user_usage_tiers')).paid_access_until;
  await db.exec('SET ROLE authenticated');await assert.rejects(db.query('select admin_cancel_billing_subscription($1,$2)',[uid,s.id]),/permission denied|does not exist/);await db.exec('RESET ROLE');
  await db.exec('SET ROLE service_role');const result=await scalar(db,'select admin_cancel_billing_subscription($1,$2) as value',[uid,s.id]);await db.exec('RESET ROLE');
  assert.equal(result.autoRenew,false);assert.equal((await row(db,'user_usage_tiers')).paid_access_until,before);assert.equal((await row(db,'billing_subscriptions')).cancel_reason,'support');
 }finally{await db.close();}
});
const premiumText='Даю согласие на автоматические списания: 4 900 ₽ каждые 30 дней за тариф «Стэйси тебя знает» с банковской карты, которой плачу сейчас, пока не отключу подписку. Принимаю условия оферты.';
const key2='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
test('cabinet keeps the active chain visible and cancellation revokes pending upgrade too',async()=>{
 const db=await database();try{
  await confirm(db,await buy(db));const current=await row(db,'billing_subscriptions');
  await buy(db,{product:'premium',text:premiumText,key:key2});
  const view=await rpc(db,'get_my_subscription');assert.equal(view.id,current.id);assert.equal(view.pendingSubscriptions.length,1);
  await rpc(db,'cancel_my_subscription',[current.id]);assert.equal(await scalar(db,"select count(*)::int as value from billing_subscriptions where auto_renew"),0);
 }finally{await db.close();}
});
test('a pending upgrade blocks renewal until expired checkout is authoritatively absent',async()=>{
 const db=await database();try{
  await confirm(db,await buy(db));const current=await row(db,'billing_subscriptions');
  const upgrade=await buy(db,{product:'premium',text:premiumText,key:key2});await due(db);
  assert.equal(await prepare(db,current),null);
  await db.query("update billing_live_orders set expires_at=clock_timestamp()-interval '16 minutes' where id=$1",[upgrade.id]);
  await scalar(db,'select record_billing_provider_state($1,-3) as value',[upgrade.id]);
  assert.ok(await prepare(db,current));
  assert.equal((await confirm(db,upgrade)).status,'paid_unfulfilled','a closed obsolete initial invoice cannot replace a current chain');
 }finally{await db.close();}
});
test('price returning to original amount still needs notice after a cheaper paid period',async()=>{
 const db=await database();try{
  await confirm(db,await buy(db));let s=await due(db);await db.exec("update billing_product_prices set amount_kopecks=199000 where product_id='basic'");
  assert.equal(await prepare(db,s),null);const notice=await scalar(db,'select claim_billing_notification() as value');await scalar(db,'select finish_billing_notification($1,$2,true) as value',[notice.id,notice.lease_token]);
  await db.exec("update billing_price_notices set delivered_at=clock_timestamp()-interval '11 days'");await confirm(db,await prepare(db,s));
  s=await due(db);await db.exec("update billing_product_prices set amount_kopecks=249000 where product_id='basic'");assert.equal(await prepare(db,s),null);
  assert.equal((await row(db,'billing_subscriptions')).accepted_amount_kopecks,249000);
 }finally{await db.close();}
});
test('failed payments and obsolete period/revision notifications are never leased',async()=>{
 const db=await database();try{
  await confirm(db,await buy(db));await db.exec("update billing_subscriptions set next_charge_at=clock_timestamp()+interval '1 day'; select queue_billing_notices(); update billing_subscriptions set next_charge_at=clock_timestamp()+interval '30 days'");
  assert.equal(await scalar(db,'select claim_billing_notification() as value'),null);
  await db.exec("update billing_product_prices set amount_kopecks=259000 where product_id='basic'; select queue_billing_notices(); update billing_product_prices set amount_kopecks=269000 where product_id='basic'");
  assert.equal(await scalar(db,'select claim_billing_notification() as value'),null);
  const s=await due(db);await db.exec("update billing_product_prices set amount_kopecks=249000 where product_id='basic'");const renewal=await prepare(db,s);
  await scalar(db,'select record_billing_provider_state($1,60) as value',[renewal.id]);await db.exec("update billing_notification_outbox set available_at=clock_timestamp()-interval '1 second'");
  const events=[];for(let i=0;i<5;i++){const n=await scalar(db,'select claim_billing_notification() as value');if(!n)break;events.push(n.event);}
  assert.equal(events.includes('renewal_unknown'),false);assert.equal(events.filter(x=>x==='renewal_failed').length,3);
 }finally{await db.close();}
});
test('late replaced initial premium cannot upgrade or replace a newer basic chain',async()=>{
 const db=await database();try{
  const old=await buy(db,{product:'premium',text:premiumText});await db.query("update billing_live_orders set expires_at=clock_timestamp()-interval '1 second' where id=$1",[old.id]);
  const fresh=await buy(db,{key:key2});await confirm(db,fresh);const end=(await row(db,'user_usage_tiers')).paid_access_until;
  assert.equal((await confirm(db,old)).status,'paid_unfulfilled');assert.equal((await row(db,'user_usage_tiers')).tier,'basic');assert.equal((await row(db,'user_usage_tiers')).paid_access_until,end);
  assert.equal(await scalar(db,"select count(*)::int as value from billing_subscriptions where auto_renew and status='active'"),1);
 }finally{await db.close();}
});
test('new checkout needs latest effective terms, existing accepted key replays unchanged',async()=>{
 const db=await database();try{
  const o=await buy(db);await db.query("insert into billing_terms_versions values('1.9',$1,clock_timestamp()-interval '1 second',$2)",['a'.repeat(64),FISCAL]);
  assert.equal((await buy(db)).id,o.id);await assert.rejects(buy(db,{product:'pack100',text:'',key:key2}),/terms_not_effective/);
 }finally{await db.close();}
});
