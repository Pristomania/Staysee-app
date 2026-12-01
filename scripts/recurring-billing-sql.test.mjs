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
