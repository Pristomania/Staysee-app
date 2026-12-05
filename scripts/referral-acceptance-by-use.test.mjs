import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync,existsSync} from 'node:fs';
import {referralDatabase,referralQuote,referralBuy,uid,other,rpc,scalar,asUser} from './lib/referral-test-db.mjs';

const friend='cccccccc-cccc-4ccc-8ccc-cccccccccccc',version='1.2',hash='e'.repeat(64);
async function setup({apply180=true}={}){
 const db=await referralDatabase();
 await db.exec("ALTER TABLE auth.users ADD COLUMN IF NOT EXISTS raw_user_meta_data jsonb NOT NULL DEFAULT '{}'::jsonb");
 for(const name of ['20261205040000_176_referral_from_signup.sql','20261205050100_179_test_promo99.sql','20261205060000_180_referral_acceptance_by_use.sql']){
  if(!apply180&&name.includes('_180_'))continue;
  const file=new URL('../supabase/migrations/'+name,import.meta.url);if(existsSync(file))await db.exec(readFileSync(file,'utf8'));
 }
 await db.exec('update referral_settings set enabled=true');return db;
}
async function configure(db,v=version,h=hash){await db.query("update referral_settings set use_rules_version=$1,use_rules_hash=$2,use_rules_effective_at=clock_timestamp()-interval '1 second',conditional_rules_version=$1,conditional_rules_hash=$2",[v,h]);}
async function invited(db){
 const code=(await rpc(db,'get_my_referral_wallet',[],other)).code;
 await db.query('insert into auth.users(id,raw_user_meta_data) values($1,$2)',[friend,JSON.stringify({referral_code:code,consents:{terms:{version:'1.17'}}})]);
 await db.query('insert into profiles(id) values($1)',[friend]);await db.query('insert into user_usage_tiers(user_id) values($1)',[friend]);
 return friend;
}
async function buy(db,q,owner=uid,v=version,h=hash,key='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'){
 const terms=(await db.query('select * from billing_terms_versions limit 1')).rows[0];
 const price=(await db.query('select * from billing_product_prices where product_id=$1',[q.productId])).rows[0];
 const consent=['basic','premium'].includes(q.productId)?await scalar(db,'select billing_recurring_consent($1,$2) as value',[price.amount_kopecks,price.label]):'';
 return scalar(db,'select create_referral_billing_checkout($1,$2,$3,$4,false,$5,$6,$7,$8,$9,true,$10,$11) as value',[owner,q.productId,key,'StaySee_AI',terms.offer_hash,q.testRecurringText??consent,terms.fiscal_text,q.id,q.bonusDiscountKopecks>0,v,h]);
}
const confirm=(db,o,amount=o.amount_kopecks)=>scalar(db,'select confirm_billing_live_order($1,$2) as value',[o.id,amount]);
const proofs=db=>db.query('select * from referral_rule_acceptances order by accepted_at,order_id').then(r=>r.rows);

test('signup links an invitation but does not assert acceptance of any rules',async()=>{
 const db=await setup();try{
  await invited(db);const link=await scalar(db,'select to_jsonb(l) as value from referral_links l where user_id=$1',[friend]);
  assert.equal(link.inviter_id,other);assert.equal(link.rules_version,null);assert.equal(link.rules_hash,null);
  assert.equal(link.attribution_method,'signup_link');assert.deepEqual(await proofs(db),[]);
  assert.deepEqual(await scalar(db,'select raw_user_meta_data as value from auth.users where id=$1',[friend]),{consents:{terms:{version:'1.17'}}});
  assert.equal((await rpc(db,'get_my_referral_wallet',[],friend)).welcomeEligible,true);
 }finally{await db.close();}
});
test('welcome5 use is accepted only after fulfilled payment, with immutable rules and no duplicate on callback replay',async()=>{
 const db=await setup();try{
  await configure(db);await invited(db);const q=await referralQuote(db,'pack100',false,friend);
  assert.equal(q.welcomeDiscountKopecks,4950);assert.deepEqual(await proofs(db),[]);
  const o=await buy(db,q,friend);assert.deepEqual(await proofs(db),[]);
  await assert.rejects(confirm(db,o,o.amount_kopecks+1),/amount_mismatch/);assert.deepEqual(await proofs(db),[]);
  await configure(db,'1.3','f'.repeat(64));
  assert.equal((await buy(db,q,friend)).id,o.id,'frozen order reopens after publication changes');
  await confirm(db,o);await confirm(db,o);
  const rows=await proofs(db);assert.equal(rows.length,1);assert.equal(rows[0].user_id,friend);assert.equal(rows[0].kind,'welcome_purchase');
  assert.equal(rows[0].rules_version,version);assert.equal(rows[0].rules_hash,hash);assert.equal(rows[0].discount_kopecks,4950);
  assert.equal(rows[0].order_id,o.id);assert.equal((await rpc(db,'get_my_referral_wallet',[],other)).pendingKopecks,4702);
 }finally{await db.close();}
});
test('bonus use has an independent owner acceptance; quote, balance and pending payment have none',async()=>{
 const db=await setup();try{
  await configure(db);await scalar(db,"select referral_write($1,'acceptance-credit',40000,0,0,'adjustment',null) as value",[uid]);
  await rpc(db,'get_my_referral_wallet');const q=await referralQuote(db,'pack100',true);
  const o=await buy(db,q);assert.deepEqual(await proofs(db),[]);await confirm(db,o);
  const rows=await proofs(db);assert.equal(rows.length,1);assert.equal(rows[0].user_id,uid);assert.equal(rows[0].kind,'bonus_purchase');assert.equal(rows[0].discount_kopecks,29700);
 }finally{await db.close();}
});
test('unpublished, future, missing and stale rules cannot create discounted orders or reserve money',async()=>{
 const db=await setup();try{
  await invited(db);const q=await referralQuote(db,'pack100',false,friend);
  await assert.rejects(buy(db,q,friend),/referral_rules_not_ready/);
  await configure(db);await db.exec("update referral_settings set use_rules_effective_at=clock_timestamp()+interval '1 day'");
  await assert.rejects(buy(db,q,friend),/referral_rules_not_ready/);await configure(db);
  for(const [v,h] of [[null,null],['1.1',hash],[version,'f'.repeat(64)]])await assert.rejects(buy(db,q,friend,v,h),/referral_rules_not_ready/);
  assert.equal(await scalar(db,'select count(*)::int as value from billing_live_orders'),0);assert.deepEqual(await proofs(db),[]);
 }finally{await db.close();}
});
test('paid-unfulfilled and full-price purchases do not invent referral acceptance',async()=>{
 const db=await setup();try{
  await configure(db);const ordinary=await buy(db,await referralQuote(db,'pack100'));await confirm(db,ordinary);assert.deepEqual(await proofs(db),[]);
  await invited(db);const q=await referralQuote(db,'pack100',false,friend),o=await buy(db,q,friend);
  await scalar(db,"select mark_billing_dispatch($1,'failed') as value",[o.id]);
  assert.equal((await confirm(db,o)).status,'paid_unfulfilled');assert.deepEqual(await proofs(db),[]);
 }finally{await db.close();}
});
test('journal is not writable by users or service credentials and legacy claim is closed',async()=>{
 const db=await setup();try{
  for(const role of ['anon','authenticated','service_role','staysee_billing_worker'])assert.equal(await scalar(db,'select has_table_privilege($1,$2,$3) as value',[role,'public.referral_rule_acceptances','INSERT']),false);
  await assert.rejects(asUser(db,()=>db.exec('select * from referral_rule_acceptances')),/permission denied/);
  const code=(await rpc(db,'get_my_referral_wallet',[],other)).code;
  await assert.rejects(scalar(db,'select claim_referral_from_api($1,$2) as value',[uid,code]),/referral_signup_only/);
 }finally{await db.close();}
});

test('a selected renewal records no acceptance until paid and retains selected rules across publication changes',async()=>{
 const db=await setup();try{
  await configure(db);const first=await buy(db,await referralQuote(db));await confirm(db,first);
  const sub=await scalar(db,'select to_jsonb(s) as value from billing_subscriptions s where last_order_id=$1',[first.id]);
  await scalar(db,"select referral_write($1,'renew-acceptance-credit',40000,0,0,'adjustment',null) as value",[uid]);
  const state=await rpc(db,'get_my_referral_renewal',[sub.id]);
  await rpc(db,'set_my_renewal_bonus',[sub.id,true,40000,state.priceKopecks,state.nextChargeAt,state.priceRevision,true,version,hash]);
  assert.deepEqual(await proofs(db),[]);
  await configure(db,'1.3','f'.repeat(64));
  await db.query("update user_usage_tiers set paid_access_until=clock_timestamp()-interval '1 second' where user_id=$1",[uid]);
  await db.query('update billing_subscriptions set paid_until=(select paid_access_until from user_usage_tiers where user_id=$1),next_charge_at=(select paid_access_until from user_usage_tiers where user_id=$1) where id=$2',[uid,sub.id]);
  await db.query('update referral_reservations set due_at=(select next_charge_at from billing_subscriptions where id=$1) where subscription_id=$1',[sub.id]);
  const renewal=await scalar(db,'select prepare_billing_renewal($1) as value',[sub.id]);
  assert.equal(renewal.amount_kopecks,209000);assert.deepEqual(await proofs(db),[]);
  await confirm(db,renewal);const rows=await proofs(db);assert.equal(rows.length,1);
  assert.equal(rows[0].rules_version,version);assert.equal(rows[0].rules_hash,hash);assert.equal(rows[0].order_id,renewal.id);
 }finally{await db.close();}
});

test('99% test promo is not referral acceptance and works without referral publication configuration',async()=>{
 const db=await setup();try{
  const code='FICTIONAL-ACCEPT-TEST99';
  await db.query("insert into billing_test_promo_grants(user_id,code_hash,enabled,expires_at) values($1,encode(sha256(convert_to($2,'UTF8')),'hex'),true,clock_timestamp()+interval '1 day')",[uid,code]);
  const q=await scalar(db,'select quote_test_promo_checkout($1,$2,false,false,$3) as value',[uid,'pack100',code]);
  const o=await buy(db,q,uid,null,null);await confirm(db,o);
  assert.equal(o.amount_kopecks,990);assert.deepEqual(await proofs(db),[]);
 }finally{await db.close();}
});

test('corrected signup remains fail-open for unknown or disabled invitations and does not change legacy records',async()=>{
 const db=await setup();try{
  await db.query("insert into referral_links(user_id,inviter_id,rules_version,rules_hash) values($1,$2,'1.1',$3)",[uid,other,'c'.repeat(64)]);
  const saved=await scalar(db,'select to_jsonb(l) as value from referral_links l where user_id=$1',[uid]);
  await db.query('insert into auth.users(id,raw_user_meta_data) values($1,$2)',[friend,JSON.stringify({referral_code:'f'.repeat(32)})]);
  assert.equal(await scalar(db,'select count(*)::int as value from referral_links where user_id=$1',[friend]),0);
  assert.deepEqual(await scalar(db,'select raw_user_meta_data as value from auth.users where id=$1',[friend]),{});
  const code=(await rpc(db,'get_my_referral_wallet',[],other)).code,second='dddddddd-dddd-4ddd-8ddd-dddddddddddd';
  await db.exec('update referral_settings set enabled=false');
  await db.query('insert into auth.users(id,raw_user_meta_data) values($1,$2)',[second,JSON.stringify({referral_code:code})]);
  assert.equal(await scalar(db,'select count(*)::int as value from referral_links where user_id=$1',[second]),0);
  await db.exec('update referral_settings set enabled=true; ALTER TABLE referral_links ADD CONSTRAINT fixture_failure CHECK(false) NOT VALID');
  const third='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
  await db.query('insert into auth.users(id,raw_user_meta_data) values($1,$2)',[third,JSON.stringify({referral_code:code})]);
  assert.equal(await scalar(db,'select count(*)::int as value from auth.users where id=$1',[third]),1);
  assert.equal(await scalar(db,'select count(*)::int as value from referral_links where user_id=$1',[third]),0);
  assert.deepEqual(await scalar(db,'select to_jsonb(l) as value from referral_links l where user_id=$1',[uid]),saved);
  assert.deepEqual(await proofs(db),[]);
 }finally{await db.close();}
});

test('a reservation agreed under1.1 before migration180 is neither relabelled nor cancelled by1.2',async()=>{
 const db=await setup({apply180:false});try{
  await db.query("update referral_settings set conditional_rules_version='1.1',conditional_rules_hash=$1",['c'.repeat(64)]);
  const first=await referralBuy(db,await referralQuote(db));await confirm(db,first);
  const sub=await scalar(db,'select to_jsonb(s) as value from billing_subscriptions s where last_order_id=$1',[first.id]);
  await scalar(db,"select referral_write($1,'old-accepted-reserve',40000,0,0,'adjustment',null) as value",[uid]);
  const state=await rpc(db,'get_my_referral_renewal',[sub.id]);
  await rpc(db,'set_my_renewal_bonus',[sub.id,true,40000,state.priceKopecks,state.nextChargeAt,state.priceRevision,true,'1.1','c'.repeat(64)]);
  await db.exec(readFileSync(new URL('../supabase/migrations/20261205060000_180_referral_acceptance_by_use.sql',import.meta.url),'utf8'));
  await configure(db);
  await db.query("update user_usage_tiers set paid_access_until=clock_timestamp()-interval '1 second' where user_id=$1",[uid]);
  await db.query('update billing_subscriptions set paid_until=(select paid_access_until from user_usage_tiers where user_id=$1),next_charge_at=(select paid_access_until from user_usage_tiers where user_id=$1) where id=$2',[uid,sub.id]);
  await db.query('update referral_reservations set due_at=(select next_charge_at from billing_subscriptions where id=$1) where subscription_id=$1',[sub.id]);
  const renewal=await scalar(db,'select prepare_billing_renewal($1) as value',[sub.id]);assert.equal(renewal.amount_kopecks,209000);
  await confirm(db,renewal);const rows=await proofs(db);assert.equal(rows.length,1);assert.equal(rows[0].rules_version,'1.1');assert.equal(rows[0].rules_hash,'c'.repeat(64));
 }finally{await db.close();}
});


test('account purge anonymizes paid rules evidence while retaining the financial record',async()=>{
 const db=await setup();try{
  await configure(db);await invited(db);
  const o=await buy(db,await referralQuote(db,'pack100',false,friend),friend);await confirm(db,o);
  await db.query('delete from auth.users where id=$1',[friend]);
  const rows=await proofs(db);assert.equal(rows.length,1);assert.equal(rows[0].user_id,null);
  assert.equal(rows[0].order_id,o.id);assert.equal(rows[0].rules_hash,hash);
 }finally{await db.close();}
});
