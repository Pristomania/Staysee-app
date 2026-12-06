import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {checkoutDeadlineDatabase,referralQuote,referralBuy,scalar,uid,other} from './lib/checkout-deadline-test-db.mjs';
const migration=new URL('../supabase/migrations/20261206080000_188_checkout_safe_resolution.sql',import.meta.url);
async function setup(){const db=await checkoutDeadlineDatabase();if(existsSync(migration))await db.exec(readFileSync(migration,'utf8'));return db;}
const second='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const age=(db,id,seconds)=>db.query("UPDATE billing_live_orders SET expires_at=clock_timestamp()-make_interval(secs=>$2) WHERE id=$1",[id,seconds]);
const state=(db,id,value)=>scalar(db,'SELECT record_billing_provider_state($1,$2) AS value',[id,value]);
const detail=(db,id)=>scalar(db,'SELECT to_jsonb(d) AS value FROM billing_checkout_details d WHERE order_id=$1',[id]);

test('new invoices allow a full hour while old signed58minute invoices stay frozen',async()=>{
 const db=await checkoutDeadlineDatabase();try{
  const q=await referralQuote(db,'pack100'),old=await referralBuy(db,q);
  if(existsSync(migration))await db.exec(readFileSync(migration,'utf8'));
  assert.equal((await referralBuy(db,q)).expires_at,old.expires_at);
  await state(db,old.id,10);await age(db,old.id,121);await state(db,old.id,10);
  const fresh=await referralBuy(db,await referralQuote(db,'pack100'),second);
  assert.equal(await scalar(db,'SELECT extract(epoch FROM expires_at-created_at)::int AS value FROM billing_live_orders WHERE id=$1',[fresh.id]),3600);
 }finally{await db.close();}
});

test('early no-payment observation cannot close initial invoice until a fresh lookup after grace',async()=>{
 const db=await setup();try{
  const o=await referralBuy(db,await referralQuote(db,'pack100'));
  for(const s of [-3,10,60]){await age(db,o.id,30);await state(db,o.id,s);assert.notEqual((await detail(db,o.id)).dispatch_state,'failed');}
  assert.equal(await scalar(db,'SELECT claim_expired_checkout_check($1,$2) AS value',[uid,o.id]),null);
  await age(db,o.id,121);assert.notEqual((await detail(db,o.id)).dispatch_state,'failed');
  await db.query('UPDATE billing_checkout_details SET reconcile_checked_at=NULL WHERE order_id=$1',[o.id]);
  const c=await scalar(db,'SELECT claim_expired_checkout_check($1,$2) AS value',[uid,o.id]);assert.ok(c);
  await scalar(db,'SELECT finish_expired_checkout_check($1,$2,$3,-3) AS value',[uid,o.id,c.token]);
  assert.equal((await detail(db,o.id)).dispatch_state,'failed');
 }finally{await db.close();}
});

for(const s of [null,5,20,50,80,100])test(`expired provider ${s} blocks a new invoice even after four hours`,async()=>{
 const db=await setup();try{
  const o=await referralBuy(db,await referralQuote(db,'pack100'));await age(db,o.id,14400);await state(db,o.id,s);
  await assert.rejects(referralBuy(db,await referralQuote(db,'pack100'),second),/checkout_pending/);
  assert.equal(await scalar(db,'SELECT count(*)::int AS value FROM billing_live_orders'),1);
  assert.equal(await scalar(db,'SELECT count(*)::int AS value FROM message_packs'),0);
 }finally{await db.close();}
});

test('fresh authoritative absence releases admission; late signed money stays visible and never creates a third order',async()=>{
 const db=await setup();try{
  const o=await referralBuy(db,await referralQuote(db,'pack100'));await age(db,o.id,121);await state(db,o.id,-3);
  const next=await referralBuy(db,await referralQuote(db,'pack100'),second);assert.notEqual(next.id,o.id);
  await scalar(db,'SELECT confirm_billing_live_order($1,$2) AS value',[o.id,o.amount_kopecks]);
  assert.equal(await scalar(db,'SELECT status AS value FROM billing_live_orders WHERE id=$1',[o.id]),'paid_unfulfilled');
  assert.equal(await scalar(db,'SELECT count(*)::int AS value FROM billing_live_orders'),2);
 }finally{await db.close();}
});

test('welcome claim does not lapse by age, including when a historical bypass moved first_order_id',async()=>{
 const db=await setup();try{
  await db.query('INSERT INTO referral_links(user_id,inviter_id,rules_version,rules_hash) VALUES($1,$2,$3,$4)',[uid,other,'1.1','a'.repeat(64)]);
  const o=await referralBuy(db,await referralQuote(db,'pack100'));await age(db,o.id,14400);
  assert.equal(await scalar(db,'SELECT referral_first_order_lapsed($1) AS value',[o.id]),false);
  await db.query('UPDATE referral_links SET first_order_id=NULL WHERE user_id=$1',[uid]);
  await assert.rejects(referralBuy(db,await referralQuote(db,'basic'),second),/checkout_pending/);
 }finally{await db.close();}
});

test('a stale observation cannot erase observed money even after grace',async()=>{
 const db=await setup();try{
  const o=await referralBuy(db,await referralQuote(db,'pack100'));await age(db,o.id,121);await state(db,o.id,100);
  for(const s of [null,-3,5,10,20,60])await state(db,o.id,s);
  assert.equal((await detail(db,o.id)).provider_state,100);assert.notEqual((await detail(db,o.id)).dispatch_state,'failed');
 }finally{await db.close();}
});

for(const s of [10,60])test(`authoritative ${s} after grace closes an invoice and releases same-purpose admission`,async()=>{
 const db=await setup();try{
  const o=await referralBuy(db,await referralQuote(db,'pack100'));await age(db,o.id,121);await state(db,o.id,s);
  assert.equal((await detail(db,o.id)).dispatch_state,'failed');
  assert.ok((await referralBuy(db,await referralQuote(db,'pack100'),second)).id);
 }finally{await db.close();}
});

test('basic and premium share an unresolved purpose, while a message package is independent',async()=>{
 const db=await setup();try{
  const o=await referralBuy(db,await referralQuote(db,'basic'));await age(db,o.id,121);await state(db,o.id,20);
  await assert.rejects(referralBuy(db,await referralQuote(db,'premium'),second),/checkout_pending/);
  assert.ok((await referralBuy(db,await referralQuote(db,'pack100'),second)).id);
 }finally{await db.close();}
});

test('same idempotency key returns its old frozen invoice, never a second invoice',async()=>{
 const db=await setup();try{
  const q=await referralQuote(db,'pack100'),o=await referralBuy(db,q);await age(db,o.id,121);await state(db,o.id,20);
  assert.equal((await referralBuy(db,q)).id,o.id);
  assert.equal(await scalar(db,'SELECT count(*)::int AS value FROM billing_live_orders'),1);
 }finally{await db.close();}
});

test('full current referral stack preserves rules and test99 price while preventing expiry bypass',async()=>{
 const db=await setup();try{
  await db.exec("ALTER TABLE auth.users ADD COLUMN IF NOT EXISTS raw_user_meta_data jsonb NOT NULL DEFAULT '{}'::jsonb");
  for(const name of ['20261205040000_176_referral_from_signup.sql','20261205050100_179_test_promo99.sql','20261205060000_180_referral_acceptance_by_use.sql'])await db.exec(readFileSync(new URL('../supabase/migrations/'+name,import.meta.url),'utf8'));
  await db.query("UPDATE referral_settings SET use_rules_version='1.2',use_rules_hash=$1,use_rules_effective_at=clock_timestamp()-interval '1 second',conditional_rules_version='1.2',conditional_rules_hash=$1",['e'.repeat(64)]);
  const code='FICTIONAL-SAFE-TEST99';
  await db.query("INSERT INTO billing_test_promo_grants(user_id,code_hash,enabled,expires_at) VALUES($1,encode(sha256(convert_to($2,'UTF8')),'hex'),true,clock_timestamp()+interval '1 day')",[uid,code]);
  const q=await scalar(db,'SELECT quote_test_promo_checkout($1,$2,false,false,$3) AS value',[uid,'pack100',code]);
  const o=await referralBuy(db,q);assert.equal(o.amount_kopecks,990);await age(db,o.id,14400);await state(db,o.id,100);
  const next=await scalar(db,'SELECT quote_test_promo_checkout($1,$2,false,false,$3) AS value',[uid,'pack100',code]);
  await assert.rejects(referralBuy(db,next,second),/checkout_pending/);
  assert.equal(await scalar(db,'SELECT count(*)::int AS value FROM referral_rule_acceptances'),0);
 }finally{await db.close();}
});

test('renewal money-seen monotonicity survives migration188 with newer distinct observations',async()=>{
 const db=await setup();try{
  const o=await referralBuy(db,await referralQuote(db,'basic'));
  await db.query("UPDATE billing_checkout_details SET phase='renewal',due_at=clock_timestamp(),dispatch_state='attempted',dispatch_at=clock_timestamp() WHERE order_id=$1",[o.id]);
  await state(db,o.id,100);await state(db,o.id,10);
  assert.equal((await detail(db,o.id)).provider_state,100);
  assert.notEqual((await detail(db,o.id)).dispatch_state,'failed');
 }finally{await db.close();}
});

test('legacy orders without checkout details do not become invisible permanent new-style blockers',async()=>{
 const db=await setup();try{
  const o=await referralBuy(db,await referralQuote(db,'pack100'));
  await db.query('DELETE FROM billing_order_discounts WHERE order_id=$1',[o.id]);
  await db.query('DELETE FROM billing_checkout_details WHERE order_id=$1',[o.id]);
  await age(db,o.id,14400);
  assert.ok((await referralBuy(db,await referralQuote(db,'pack100'),second)).id);
 }finally{await db.close();}
});

test('a pinned ineligible invoice cannot starve expiry checking for another owned purpose',async()=>{
 const db=await setup();try{
  const a=await referralBuy(db,await referralQuote(db,'basic'));
  const b=await referralBuy(db,await referralQuote(db,'pack100'),second);await age(db,b.id,121);
  const c=await scalar(db,'SELECT claim_expired_checkout_check($1,$2) AS value',[uid,a.id]);assert.equal(c?.orderId,b.id);
 }finally{await db.close();}
});

test('a pinned processing invoice cannot repeatedly starve an unchecked second purpose',async()=>{
 const db=await setup();try{
  const a=await referralBuy(db,await referralQuote(db,'basic'));
  const b=await referralBuy(db,await referralQuote(db,'pack100'),second);await age(db,a.id,121);await age(db,b.id,121);
  await db.query("UPDATE billing_checkout_details SET provider_state=20,reconcile_checked_at=clock_timestamp()-interval '61 seconds' WHERE order_id=$1",[a.id]);
  const c=await scalar(db,'SELECT claim_expired_checkout_check($1,$2) AS value',[uid,a.id]);assert.equal(c?.orderId,b.id);
 }finally{await db.close();}
});

test('a pre-grace observation does not postpone the first authoritative lookup after grace',async()=>{
 const db=await setup();try{
  const o=await referralBuy(db,await referralQuote(db,'pack100'));await age(db,o.id,121);
  await db.query("UPDATE billing_checkout_details SET provider_state=-3,reconcile_checked_at=clock_timestamp()-interval '30 seconds' WHERE order_id=$1",[o.id]);
  const c=await scalar(db,'SELECT claim_expired_checkout_check($1,$2) AS value',[uid,o.id]);assert.equal(c?.orderId,o.id);
 }finally{await db.close();}
});

test('existing service-only legacy constructor remains callable while ordinary clients cannot invoke it',async()=>{
 const db=await setup();try{
  for(const role of ['anon','authenticated']){
   await db.exec('SET ROLE '+role);
   await assert.rejects(scalar(db,"SELECT create_billing_live_order($1,'pack100',$2,'StaySee_AI') AS value",[uid,second]),/permission denied/);
   await db.exec('RESET ROLE');
  }
  await db.exec('SET ROLE service_role');
  const o=await scalar(db,"SELECT create_billing_live_order($1,'pack100',$2,'StaySee_AI') AS value",[uid,second]);
  assert.equal(o.product_id,'pack100');await db.exec('RESET ROLE');
 }finally{await db.close();}
});
