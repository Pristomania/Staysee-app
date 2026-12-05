import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync,existsSync} from 'node:fs';
import {referralDatabase,referralQuote,referralBuy,uid,other,rpc,scalar} from './lib/referral-test-db.mjs';
const migration=new URL('../supabase/migrations/20261205050100_179_test_promo99.sql',import.meta.url);
const code='FICTIONAL-DAY-TEST99';
async function setup(){
 const db=await referralDatabase();await db.exec('update referral_settings set enabled=true');
 if(existsSync(migration))await db.exec(readFileSync(migration,'utf8'));
 // No production connection: provision one fictional allowlisted user in PGlite only.
 await db.query("insert into billing_test_promo_grants(user_id,code_hash,enabled,expires_at) values($1,encode(sha256(convert_to($2,'UTF8')),'hex'),true,clock_timestamp()+interval '1 day')",[uid,code]);
 return db;
}
const quote=(db,product='basic',owner=uid,offered=code,use=false)=>scalar(db,'select quote_test_promo_checkout($1,$2,false,$3,$4) as value',[owner,product,use,offered]);
async function buy(db,q,key='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',owner=uid){
 const terms=(await db.query('select * from billing_terms_versions limit 1')).rows[0];
 return scalar(db,'select create_referral_billing_checkout($1,$2,$3,$4,false,$5,$6,$7,$8,false) as value',[owner,q.productId,key,'StaySee_AI',terms.offer_hash,q.testRecurringText??'',terms.fiscal_text,q.id]);
}
const confirm=(db,o)=>scalar(db,'select confirm_billing_live_order($1,$2) as value',[o.id,o.amount_kopecks]);

test('test promo freezes 99% discount and fiscal sum; foreign user, bad code and stacking cannot obtain it',async()=>{
 const db=await setup();try{
  for(const [product,want] of [['basic',2490],['premium',4900],['pack100',990],['voice60',390]]){
   const q=await quote(db,product);assert.equal(q.payableKopecks,want);assert.equal(q.promoDiscountKopecks,q.grossKopecks-want);assert.equal(q.welcomeDiscountKopecks,0);assert.equal(q.bonusDiscountKopecks,0);
  }
  await assert.rejects(quote(db,'basic',other),/test_promo_unavailable/);
  await assert.rejects(quote(db,'basic',uid,'WRONG-CODE'),/test_promo_unavailable/);
  await assert.rejects(quote(db,'basic',uid,code,true),/discounts_cannot_stack/);
  const q=await quote(db),o=await buy(db,q);assert.equal(o.amount_kopecks,2490);assert.equal(JSON.parse(o.receipt_json).items[0].sum,24.9);
  assert.equal((await buy(db,q)).id,o.id);
  await assert.rejects(buy(db,q,undefined,other),/referral_quote_invalid|test_promo_unavailable/);
  assert.equal(await scalar(db,"select amount_kopecks as value from billing_product_prices where product_id='basic'"),249000);
  assert.equal((await confirm(db,o)).status,'applied');assert.equal((await confirm(db,o)).duplicate,true);
  assert.equal(await scalar(db,'select count(*)::int as value from referral_rewards'),0);
  assert.equal((await rpc(db,'get_my_subscription')).nextAmountRub,24.9);
 }finally{await db.close();}
});

test('promo revocation blocks new orders and early renewal without disturbing paid access or falling back to full price',async()=>{
 const db=await setup();try{
  const q=await quote(db),o=await buy(db,q);await confirm(db,o);
  const s=await scalar(db,'select to_jsonb(s) as value from billing_subscriptions s where last_order_id=$1',[o.id]);
  const access=await scalar(db,'select paid_access_until::text as value from user_usage_tiers where user_id=$1',[uid]);
  assert.ok(new Date(s.paid_until)-new Date(s.next_charge_at)>29*86400000);
  await db.query('update billing_test_promo_grants set enabled=false where user_id=$1',[uid]);
  assert.equal(await scalar(db,'select auto_renew as value from billing_subscriptions where id=$1',[s.id]),false,'revoking a test grant immediately stops its renewal');
  await assert.rejects(quote(db),/test_promo_unavailable/);
  await db.query("update billing_subscriptions set next_charge_at=clock_timestamp()-interval '1 second' where id=$1",[s.id]);
  assert.equal(await scalar(db,'select prepare_billing_renewal($1) as value',[s.id]),null);
  assert.equal(await scalar(db,'select paid_access_until::text as value from user_usage_tiers where user_id=$1',[uid]),access);
  assert.equal(await scalar(db,'select auto_renew as value from billing_subscriptions where id=$1',[s.id]),false);
  assert.equal(await scalar(db,'select count(*)::int as value from billing_live_orders'),1);
 }finally{await db.close();}
});

test('cancellation, grant expiry and full refund cannot authorize an early test debit',async()=>{
 for(const stop of ['cancel','expire','refund']){
  const db=await setup();try{
   const first=await buy(db,await quote(db));await confirm(db,first);
   const s=await scalar(db,'select to_jsonb(s) as value from billing_subscriptions s where last_order_id=$1',[first.id]);
   if(stop==='refund'){
    await scalar(db,'select record_full_manual_billing_refund($1,$2,$3,$4,$5) as value',[first.id,uid,String(first.invoice_id),first.amount_kopecks,'fixture-promo-refund']);
    assert.equal(await scalar(db,'select prepare_billing_renewal($1) as value',[s.id]),null);
    continue;
   }
   await db.query("update billing_subscriptions set next_charge_at=clock_timestamp()-interval '1 second' where id=$1",[s.id]);
   const early=await scalar(db,'select prepare_billing_renewal($1) as value',[s.id]);
   if(stop==='cancel')await rpc(db,'cancel_my_subscription',[s.id]);
   if(stop==='expire')await db.query("update billing_test_promo_grants set expires_at=clock_timestamp()-interval '1 second' where user_id=$1",[uid]);
   const pid=await scalar(db,'select pg_backend_pid() as value');
   assert.equal(await scalar(db,'select authorize_billing_dispatch($1,$2) as value',[early.id,pid]),false,stop);
  }finally{await db.close();}
 }
});

test('one early renewal keeps entitlement intact, authorizes exact discounted money once and stops further billing',async()=>{
 const db=await setup();try{
  const q=await quote(db),first=await buy(db,q);await confirm(db,first);
  const s=await scalar(db,'select to_jsonb(s) as value from billing_subscriptions s where last_order_id=$1',[first.id]);
  assert.equal(await scalar(db,'select prepare_billing_renewal($1) as value',[s.id]),null);
  const access=await scalar(db,'select paid_access_until::text as value from user_usage_tiers where user_id=$1',[uid]);
  await db.query("update billing_subscriptions set next_charge_at=clock_timestamp()-interval '1 second' where id=$1",[s.id]);
  const renewal=await scalar(db,'select prepare_billing_renewal($1) as value',[s.id]);assert.equal(renewal.amount_kopecks,2490);assert.equal(JSON.parse(renewal.receipt_json).items[0].sum,24.9);
  assert.equal(await scalar(db,'select paid_access_until::text as value from user_usage_tiers where user_id=$1',[uid]),access);
  assert.equal(await scalar(db,'select prepare_billing_renewal($1) as value',[s.id]),null);
  const pid=await scalar(db,'select pg_backend_pid() as value');
  assert.equal(await scalar(db,'select authorize_billing_dispatch($1,$2) as value',[renewal.id,pid]),true);
  assert.equal(await scalar(db,'select authorize_billing_dispatch($1,$2) as value',[renewal.id,pid]),false);
  assert.equal((await confirm(db,renewal)).status,'applied');assert.equal((await confirm(db,renewal)).duplicate,true);
  const renewedUntil=await scalar(db,'select paid_access_until as value from user_usage_tiers where user_id=$1',[uid]);
  assert.ok(new Date(renewedUntil)-new Date(s.paid_until)>=30*86400000-1000,'a second payment credits a full second period');
  assert.equal(await scalar(db,'select auto_renew as value from billing_subscriptions where id=$1',[s.id]),false);
  assert.equal(await scalar(db,'select prepare_billing_renewal($1) as value',[s.id]),null);
  assert.equal(await scalar(db,'select count(*)::int as value from billing_live_orders'),2);
 }finally{await db.close();}
});

test('test subscriptions cannot reserve real points and never queue a catalog-price reminder',async()=>{
 const db=await setup();try{
  const first=await buy(db,await quote(db));await confirm(db,first);
  const s=await scalar(db,'select to_jsonb(s) as value from billing_subscriptions s where last_order_id=$1',[first.id]);
  await scalar(db,"select referral_write($1,'promo-test-credit',10000,0,0,'adjustment',null) as value",[uid]);
  const wBefore=await rpc(db,'get_my_referral_wallet');
  await assert.rejects(db.query("insert into referral_reservations(user_id,subscription_id,amount_kopecks,due_at,price_revision) values($1,$2,1000,$3,1)",[uid,s.id,s.next_charge_at]),/discounts_cannot_stack/);
  assert.equal((await rpc(db,'get_my_referral_wallet')).availableKopecks,wBefore.availableKopecks);
  await scalar(db,'select queue_billing_notices() as value');
  assert.equal(await scalar(db,"select count(*)::int as value from billing_notification_outbox where subscription_id=$1 and event in ('renewal_reminder','price_change')",[s.id]),0);
  await db.query("update user_usage_tiers set tier='free',access_source='manual',paid_access_until=null,unlimited_usage=false where user_id=$1",[other]);
  const normal=await referralBuy(db,await referralQuote(db,'basic',false,other),'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',other);await confirm(db,normal);
  await db.query("update billing_subscriptions set next_charge_at=clock_timestamp()+interval '1 hour' where user_id=$1",[other]);await scalar(db,'select queue_billing_notices() as value');
  const notice=await scalar(db,'select claim_billing_notification() as value');assert.equal(notice.user_id,other);assert.equal(notice.amount_kopecks,249000);
 }finally{await db.close();}
});

test('refund of the test chain never revokes a subsequently purchased unrelated plan; total order cap includes the child',async()=>{
 const db=await setup();try{
  const first=await buy(db,await quote(db));await confirm(db,first);
  const s=await scalar(db,'select to_jsonb(s) as value from billing_subscriptions s where last_order_id=$1',[first.id]);
  await db.query("update billing_subscriptions set next_charge_at=clock_timestamp()-interval '1 second' where id=$1",[s.id]);
  const child=await scalar(db,'select prepare_billing_renewal($1) as value',[s.id]);await confirm(db,child);
  const later=await referralBuy(db,await referralQuote(db,'premium'),'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');await confirm(db,later);
  const until=await scalar(db,'select paid_access_until::text as value from user_usage_tiers where user_id=$1',[uid]);
  for(const order of [child,first])await scalar(db,'select record_full_manual_billing_refund($1,$2,$3,$4,$5) as value',[order.id,uid,String(order.invoice_id),order.amount_kopecks,'fixture-unrelated-'+order.id]);
  assert.equal(await scalar(db,'select tier as value from user_usage_tiers where user_id=$1',[uid]),'premium');assert.equal(await scalar(db,'select paid_access_until::text as value from user_usage_tiers where user_id=$1',[uid]),until);
 }finally{await db.close();}
 const capped=await setup();try{
  await capped.query('update billing_test_promo_grants set max_orders=1 where user_id=$1',[uid]);
  const o=await buy(capped,await quote(capped));await confirm(capped,o);const s=await scalar(capped,'select to_jsonb(s) as value from billing_subscriptions s where last_order_id=$1',[o.id]);
  await capped.query("update billing_subscriptions set next_charge_at=clock_timestamp()-interval '1 second' where id=$1",[s.id]);
  assert.equal(await scalar(capped,'select prepare_billing_renewal($1) as value',[s.id]),null);assert.equal(await scalar(capped,'select count(*)::int as value from billing_live_orders'),1);
 }finally{await capped.close();}
});

test('retry still obeys account and sales gates; new promo creation obeys rollout gates',async()=>{
 const db=await setup();try{
  const q=await quote(db,'pack100');const o=await buy(db,q);
  await db.query('update user_usage_tiers set is_suspended=true where user_id=$1',[uid]);
  await assert.rejects(buy(db,q),/account_inactive/);await db.query('update user_usage_tiers set is_suspended=false where user_id=$1',[uid]);
  await db.exec('update billing_live_settings set create_enabled=false');await assert.rejects(buy(db,q),/live_creation_disabled/);await db.exec('update billing_live_settings set create_enabled=true');
  const fresh=await quote(db,'pack100');await db.exec('update referral_settings set enabled=false');
  await assert.rejects(buy(db,fresh,'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'),/referrals_disabled/);
  assert.equal(await scalar(db,'select count(*)::int as value from billing_live_orders'),1);assert.equal(o.amount_kopecks,990);
 }finally{await db.close();}
});

test('refunding either early-test payment preserves the other paid period, and refunding both never resurrects access',async()=>{
 for(const reverse of [false,true]){
  const db=await setup();try{
   const first=await buy(db,await quote(db));await confirm(db,first);
   const s=await scalar(db,'select to_jsonb(s) as value from billing_subscriptions s where last_order_id=$1',[first.id]);
   await db.query('update user_usage_tiers set period_requests_used=7 where user_id=$1',[uid]);
   await db.query("update billing_subscriptions set next_charge_at=clock_timestamp()-interval '1 second' where id=$1",[s.id]);
   const child=await scalar(db,'select prepare_billing_renewal($1) as value',[s.id]);await confirm(db,child);
   await db.query('update user_usage_tiers set period_requests_used=3 where user_id=$1',[uid]);
   const refund=o=>scalar(db,'select record_full_manual_billing_refund($1,$2,$3,$4,$5) as value',[o.id,uid,String(o.invoice_id),o.amount_kopecks,'fixture-return-'+o.id]);
   const pair=reverse?[first,child]:[child,first];
   await refund(pair[0]);
   const remaining=await scalar(db,'select paid_access_until as value from user_usage_tiers where user_id=$1',[uid]);
   assert.ok(new Date(remaining)>Date.now()+29*86400000,'one still-paid month survives the other refund');
   if(!reverse){assert.equal(new Date(remaining).getTime(),new Date(s.paid_until).getTime());assert.equal(await scalar(db,'select period_requests_used as value from user_usage_tiers where user_id=$1',[uid]),10);}
   await refund(pair[1]);await refund(pair[0]);
   assert.equal(await scalar(db,'select tier as value from user_usage_tiers where user_id=$1',[uid]),'free');
   assert.equal(await scalar(db,'select auto_renew as value from billing_subscriptions where id=$1',[s.id]),false);
  }finally{await db.close();}
 }
});

test('stale test cleanup stops changed-price and interrupted attempts without another worker shortlist slot',async()=>{
 for(const interrupted of [false,true]){
  const db=await setup();try{
   const first=await buy(db,await quote(db));await confirm(db,first);
   const s=await scalar(db,'select to_jsonb(s) as value from billing_subscriptions s where last_order_id=$1',[first.id]);
   await db.query("update billing_subscriptions set next_charge_at=clock_timestamp()-interval '1 second' where id=$1",[s.id]);
   if(interrupted)await scalar(db,'select prepare_billing_renewal($1) as value',[s.id]);else await db.exec("update billing_product_prices set amount_kopecks=300000 where product_id='basic'");
   await scalar(db,'select pause_stale_test_promos() as value');
   assert.equal(await scalar(db,'select auto_renew as value from billing_subscriptions where id=$1',[s.id]),false);
  }finally{await db.close();}
 }
});

test('ordinary referral checkout stays ordinary and test-only internals are not public RPCs',async()=>{
 const db=await setup();try{
  const q=await referralQuote(db),o=await referralBuy(db,q);assert.equal(o.amount_kopecks,249000);assert.equal(q.promoDiscountKopecks,undefined);
  assert.equal((await confirm(db,o)).status,'applied');assert.equal((await rpc(db,'get_my_subscription')).nextAmountRub,2490);
  for(const role of ['anon','authenticated']){
   assert.equal(await scalar(db,"select has_table_privilege($1,'billing_test_promo_grants','select') as value",[role]),false);
   assert.equal(await scalar(db,"select has_function_privilege($1,'quote_test_promo_checkout(uuid,text,boolean,boolean,text)','execute') as value",[role]),false);
  }
 }finally{await db.close();}
});

test('scheduled test debit works under the restricted worker role without general auth email access',async()=>{
 const db=await setup();try{
  await db.exec('ALTER TABLE auth.users ENABLE ROW LEVEL SECURITY');await db.exec(readFileSync(new URL('../supabase/migrations/20261205020000_174_billing_mail_recipient_policy.sql',import.meta.url),'utf8'));
  const first=await buy(db,await quote(db));await confirm(db,first);const s=await scalar(db,'select to_jsonb(s) as value from billing_subscriptions s where last_order_id=$1',[first.id]);
  await db.query("update billing_subscriptions set next_charge_at=clock_timestamp()-interval '1 second' where id=$1",[s.id]);
  await db.exec('SET ROLE staysee_billing_worker');
  assert.deepEqual((await db.query('SELECT id,email FROM auth.users')).rows,[]);
  const ids=await scalar(db,'select list_due_test_promo_renewals() as value');assert.deepEqual(ids,[s.id]);
  assert.equal(await scalar(db,'select test_promo_dispatch_email($1) as value',[s.id]),'fictional@example.invalid');
  assert.equal(await scalar(db,'select test_promo_dispatch_email($1) as value',['00000000-0000-4000-8000-000000000000']),null);
  await db.exec('RESET ROLE');
 }finally{await db.exec('RESET ROLE');await db.close();}
});
