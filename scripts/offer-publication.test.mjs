import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import test from 'node:test';
import {PGlite} from '@electric-sql/pglite';
import {loadLegalDocs} from './lib/legal-documents.mjs';
import {buildLegalFiles} from './build-legal-content.mjs';
import {buildAll,buildVersionedPages} from './build-site-pages.mjs';

const migration=new URL('../supabase/migrations/20261203170000_160_offer_113_publication.sql',import.meta.url);
const approvedHash='634099677adf82f58fb9d49ccf785eaba82d28264af7a7f1f72c33a9cde393b7';
const seed=()=>readFileSync(migration,'utf8');
const currentSeed=()=>readFileSync(new URL('../supabase/migrations/20261204150000_161_offer_publication.sql',import.meta.url),'utf8');
const latestSeed=()=>readFileSync(new URL('../supabase/migrations/20261204160000_162_offer_publication.sql',import.meta.url),'utf8');
const referralTermsSeed=()=>readFileSync(new URL('../supabase/migrations/20261204200000_165_offer_publication.sql',import.meta.url),'utf8');
const refundTermsSeed=()=>readFileSync(new URL('../supabase/migrations/20261204220000_170_offer_publication.sql',import.meta.url),'utf8');
const contactTermsSeed=()=>readFileSync(new URL('../supabase/migrations/20261206020000_184_support_contacts_publication.sql',import.meta.url),'utf8');
const currentHash='beda17040a49f03c2eb906c40fece948e158cb9fc3194d37d26fae4833222a65';

test('contact publication refuses predecessor drift, unknown schedules and conflicting replacement without rewriting history',async()=>{
 for(const [setup,error] of [
  ["UPDATE billing_terms_versions SET offer_hash=repeat('a',64) WHERE version='1.17'",/offer_118_previous_version_drift/],
  ["INSERT INTO billing_terms_versions VALUES('9.9',repeat('9',64),'2028-01-01','Other')",/offer_118_unreviewed_schedule/],
  ["INSERT INTO billing_terms_versions VALUES('1.18',repeat('e',64),'2026-12-06','Fiscal')",/offer_118_conflict/],
 ]){
  const db=new PGlite();try{
   await db.exec("CREATE TABLE billing_terms_versions(version text PRIMARY KEY,offer_hash text UNIQUE NOT NULL,effective_at timestamptz NOT NULL,fiscal_text text NOT NULL); INSERT INTO billing_terms_versions VALUES('1.17','3a5a378252d787b69d60f589e91abcca9303686b28e7f7c7678a5056232dcbd0','2026-12-04','Fiscal');");
   await db.exec(setup);
   const before=(await db.query('SELECT * FROM billing_terms_versions ORDER BY version')).rows;
   await assert.rejects(db.exec(contactTermsSeed()),error);
   assert.deepEqual((await db.query('SELECT * FROM billing_terms_versions ORDER BY version')).rows,before);
  }finally{await db.close();}
 }
});

test('refund terms refuse drift, conflicts and unknown schedules without rewriting prior consents',async()=>{
 for(const [setup,error] of [
  ["UPDATE billing_terms_versions SET offer_hash=repeat('a',64) WHERE version='1.16'",/offer_117_previous_version_drift/],
  ["INSERT INTO billing_terms_versions VALUES('9.9',repeat('9',64),'2028-01-01','Other')",/offer_117_unreviewed_schedule/],
  ["INSERT INTO billing_terms_versions VALUES('1.17',repeat('e',64),'2026-12-04 00:00+03','Existing fiscal consent')",/offer_117_conflict/],
 ]){
  const db=new PGlite();try{
   await db.exec("CREATE TABLE billing_terms_versions(version text PRIMARY KEY,offer_hash text UNIQUE NOT NULL,effective_at timestamptz NOT NULL,fiscal_text text NOT NULL); INSERT INTO billing_terms_versions VALUES('1.8',repeat('2',64),'2026-12-11 00:00+03','Existing fiscal consent'); CREATE TABLE billing_live_settings(create_enabled boolean,recurring_enabled boolean); INSERT INTO billing_live_settings VALUES(false,false); CREATE TABLE billing_live_orders(id integer); CREATE TABLE billing_subscriptions(id integer);");
   await db.exec(seed());await db.exec(currentSeed());await db.exec(latestSeed());await db.exec(referralTermsSeed());await db.exec(setup);
   const before=(await db.query('SELECT * FROM billing_terms_versions ORDER BY version')).rows;
   await assert.rejects(db.exec(refundTermsSeed()),error);
   assert.deepEqual((await db.query('SELECT * FROM billing_terms_versions ORDER BY version')).rows,before);
  }finally{await db.close();}
 }
});

test('checkout registry and generated app/static outputs identify the same published document',async()=>{
 const db=new PGlite();
 try{
  await db.exec("CREATE TABLE billing_terms_versions(version text PRIMARY KEY,offer_hash text UNIQUE NOT NULL,effective_at timestamptz NOT NULL,fiscal_text text NOT NULL); INSERT INTO billing_terms_versions VALUES('1.8',repeat('2',64),'2026-12-11 00:00+03','Existing fiscal consent'); CREATE TABLE billing_live_settings(create_enabled boolean,recurring_enabled boolean); INSERT INTO billing_live_settings VALUES(false,false);");
  const before=(await db.query('SELECT * FROM billing_terms_versions')).rows;
  await db.exec(seed());await db.exec(seed());
  await db.exec('CREATE TABLE billing_live_orders(id integer); CREATE TABLE billing_subscriptions(id integer);');
  await db.exec(currentSeed());await db.exec(currentSeed());
  await db.exec("UPDATE billing_live_settings SET create_enabled=true; INSERT INTO billing_live_orders VALUES(1),(2); INSERT INTO billing_subscriptions VALUES(1);");
  const previousPublication=(await db.query("SELECT * FROM billing_terms_versions WHERE version='1.14'")).rows;
  await db.exec(latestSeed());await db.exec(latestSeed());
  const beforeReferralTerms=(await db.query('SELECT * FROM billing_terms_versions ORDER BY version')).rows;
  await db.exec(referralTermsSeed());await db.exec(referralTermsSeed());
  assert.deepEqual((await db.query("SELECT * FROM billing_terms_versions WHERE version<>'1.16' ORDER BY version")).rows,beforeReferralTerms);
  assert.deepEqual((await db.query("SELECT * FROM billing_terms_versions WHERE version='1.14'")).rows,previousPublication);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM billing_live_orders')).rows[0].n,2);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM billing_subscriptions')).rows[0].n,1);
  assert.equal((await db.query("SELECT version FROM billing_terms_versions WHERE effective_at<='2026-12-04 00:00+03' ORDER BY effective_at DESC,version DESC LIMIT 1")).rows[0].version,'1.16');
  const beforeRefundTerms=(await db.query('SELECT * FROM billing_terms_versions ORDER BY version')).rows;
  await db.exec(refundTermsSeed());await db.exec(refundTermsSeed());
  assert.deepEqual((await db.query("SELECT * FROM billing_terms_versions WHERE version<>'1.17' ORDER BY version")).rows,beforeRefundTerms);
  const beforeContacts=(await db.query('SELECT * FROM billing_terms_versions ORDER BY version')).rows;
  await db.exec(contactTermsSeed());await db.exec(contactTermsSeed());
  assert.deepEqual((await db.query("SELECT * FROM billing_terms_versions WHERE version<>'1.18' ORDER BY version")).rows,beforeContacts);
  const docs=loadLegalDocs();const hash=createHash('sha256').update(docs.offer).digest('hex');
  const app=JSON.parse(/export const OFFER_META = (\{[\s\S]*?\});/.exec(buildLegalFiles()['src/content/legal/offer.ts'])[1]);
  const registry=(await db.query("SELECT * FROM billing_terms_versions WHERE version='1.18'")).rows[0];
  assert.equal(hash,currentHash);assert.equal(app.sha256,hash);assert.equal(registry.offer_hash,hash);assert.equal(app.version,registry.version);
  assert.equal(app.effectiveDate,'6 декабря 2026 г.');
  const pages=buildAll(),pinned=buildVersionedPages();assert.equal(pages['offer.html'],pinned[`offer-v${app.version}-${hash.slice(0,12)}.html`]);
  assert.match(pages['offer.html'],/Дата публикации/);assert.doesNotMatch(pages['offer.html'],/Дата вступления/);
  const historical=(await db.query("SELECT * FROM billing_terms_versions WHERE version='1.8'")).rows[0];
  assert.equal(historical.offer_hash,before[0].offer_hash);assert.equal(historical.fiscal_text,before[0].fiscal_text);
  assert.deepEqual((await db.query('SELECT * FROM billing_live_settings')).rows,[{create_enabled:true,recurring_enabled:false}]);
  assert.equal(registry.fiscal_text,'Existing fiscal consent');
  for(const date of ['2027-01-01 00:00+03','2027-12-11 00:00+03']){
   const active=(await db.query('SELECT version FROM billing_terms_versions WHERE effective_at<=$1 ORDER BY effective_at DESC,version DESC LIMIT 1',[date])).rows;
   assert.equal(active[0].version,'1.18');
  }
 }finally{await db.close();}
});

test('publication refuses to silently replace a previously registered version with different content',async()=>{
 const db=new PGlite();try{
  await db.exec("CREATE TABLE billing_terms_versions(version text PRIMARY KEY,offer_hash text UNIQUE NOT NULL,effective_at timestamptz NOT NULL,fiscal_text text NOT NULL); INSERT INTO billing_terms_versions VALUES('1.8',repeat('2',64),'2026-12-11','Fiscal'),('1.13',repeat('f',64),'2026-12-13','Conflicting');");
  await assert.rejects(db.exec(seed()),/offer_113_conflict/);
  assert.equal((await db.query("SELECT offer_hash FROM billing_terms_versions WHERE version='1.13'")).rows[0].offer_hash,'f'.repeat(64));
 }finally{await db.close();}
});

test('publication refuses an existing version with matching document but conflicting fiscal consent',async()=>{
 const db=new PGlite();try{
  await db.exec("CREATE TABLE billing_terms_versions(version text PRIMARY KEY,offer_hash text UNIQUE NOT NULL,effective_at timestamptz NOT NULL,fiscal_text text NOT NULL); INSERT INTO billing_terms_versions VALUES('1.8',repeat('2',64),'2026-12-11','Expected fiscal consent');");
  await db.query("INSERT INTO billing_terms_versions VALUES('1.13',$1,'2026-12-13 00:00+03','Different fiscal consent')",[approvedHash]);
  await assert.rejects(db.exec(seed()),/offer_113_conflict/);
  assert.equal((await db.query("SELECT fiscal_text FROM billing_terms_versions WHERE version='1.13'")).rows[0].fiscal_text,'Different fiscal consent');
 }finally{await db.close();}
});

test('new publication refuses enabled sales, existing purchases, or unreviewed future terms without changing history',async()=>{
 for(const [setup,error] of [
  ["UPDATE billing_live_settings SET create_enabled=true",/offer_114_requires_closed_prelaunch/],
  ["INSERT INTO billing_live_orders VALUES(1)",/offer_114_requires_closed_prelaunch/],
  ["INSERT INTO billing_subscriptions VALUES(1)",/offer_114_requires_closed_prelaunch/],
  ["INSERT INTO billing_terms_versions VALUES('9.9',repeat('9',64),'2028-01-01','Other')",/offer_114_unreviewed_schedule/],
  ["INSERT INTO billing_terms_versions VALUES('1.14',repeat('e',64),'2026-12-04 00:00+03','Existing fiscal consent')",/offer_114_conflict/],
 ]){
  const db=new PGlite();try{
   await db.exec("CREATE TABLE billing_terms_versions(version text PRIMARY KEY,offer_hash text UNIQUE NOT NULL,effective_at timestamptz NOT NULL,fiscal_text text NOT NULL); INSERT INTO billing_terms_versions VALUES('1.8',repeat('2',64),'2026-12-11 00:00+03','Existing fiscal consent'); CREATE TABLE billing_live_settings(create_enabled boolean,recurring_enabled boolean); INSERT INTO billing_live_settings VALUES(false,false); CREATE TABLE billing_live_orders(id integer); CREATE TABLE billing_subscriptions(id integer);");
   await db.exec(seed());await db.exec(setup);
   const before=(await db.query('SELECT * FROM billing_terms_versions ORDER BY version')).rows;
   await assert.rejects(db.exec(currentSeed()),error);
   assert.deepEqual((await db.query('SELECT * FROM billing_terms_versions ORDER BY version')).rows,before);
  }finally{await db.close();}
 }
});

test('replaying the publication still refuses an unknown future schedule',async()=>{
 const db=new PGlite();try{
  await db.exec("CREATE TABLE billing_terms_versions(version text PRIMARY KEY,offer_hash text UNIQUE NOT NULL,effective_at timestamptz NOT NULL,fiscal_text text NOT NULL); INSERT INTO billing_terms_versions VALUES('1.8',repeat('2',64),'2026-12-11 00:00+03','Existing fiscal consent'); CREATE TABLE billing_live_settings(create_enabled boolean,recurring_enabled boolean); INSERT INTO billing_live_settings VALUES(false,false); CREATE TABLE billing_live_orders(id integer); CREATE TABLE billing_subscriptions(id integer);");
  await db.exec(seed());await db.exec(currentSeed());
  await db.exec("INSERT INTO billing_terms_versions VALUES('9.9',repeat('9',64),'2028-01-01','Other')");
  await assert.rejects(db.exec(currentSeed()),/offer_114_unreviewed_schedule/);
 }finally{await db.close();}
});


test('cleaned publication refuses conflicts and unknown schedules without rewriting history',async()=>{
 for(const [setup,error] of [
  ["UPDATE billing_terms_versions SET offer_hash=repeat('a',64) WHERE version='1.14'",/offer_115_previous_version_drift/],
  ["INSERT INTO billing_terms_versions VALUES('9.9',repeat('9',64),'2028-01-01','Other')",/offer_115_unreviewed_schedule/],
  ["INSERT INTO billing_terms_versions VALUES('1.15',repeat('e',64),'2026-12-04 00:00+03','Existing fiscal consent')",/offer_115_conflict/],
 ]){
  const db=new PGlite();try{
   await db.exec("CREATE TABLE billing_terms_versions(version text PRIMARY KEY,offer_hash text UNIQUE NOT NULL,effective_at timestamptz NOT NULL,fiscal_text text NOT NULL); INSERT INTO billing_terms_versions VALUES('1.8',repeat('2',64),'2026-12-11 00:00+03','Existing fiscal consent'); CREATE TABLE billing_live_settings(create_enabled boolean,recurring_enabled boolean); INSERT INTO billing_live_settings VALUES(false,false); CREATE TABLE billing_live_orders(id integer); CREATE TABLE billing_subscriptions(id integer);");
   await db.exec(seed());await db.exec(currentSeed());await db.exec(setup);
   const before=(await db.query('SELECT * FROM billing_terms_versions ORDER BY version')).rows;
   await assert.rejects(db.exec(latestSeed()),error);
   assert.deepEqual((await db.query('SELECT * FROM billing_terms_versions ORDER BY version')).rows,before);
  }finally{await db.close();}
 }
});
