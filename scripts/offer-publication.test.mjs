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

test('checkout registry and generated app/static outputs identify the same published document',async()=>{
 const db=new PGlite();
 try{
  await db.exec("CREATE TABLE billing_terms_versions(version text PRIMARY KEY,offer_hash text UNIQUE NOT NULL,effective_at timestamptz NOT NULL,fiscal_text text NOT NULL); INSERT INTO billing_terms_versions VALUES('1.8',repeat('2',64),'2026-12-11 00:00+03','Existing fiscal consent'); CREATE TABLE billing_live_settings(create_enabled boolean,recurring_enabled boolean); INSERT INTO billing_live_settings VALUES(false,false);");
  const before=(await db.query('SELECT * FROM billing_terms_versions')).rows;
  await db.exec(seed());await db.exec(seed());
  const docs=loadLegalDocs();const hash=createHash('sha256').update(docs.offer).digest('hex');
  const app=JSON.parse(/export const OFFER_META = (\{[\s\S]*?\});/.exec(buildLegalFiles()['src/content/legal/offer.ts'])[1]);
  const registry=(await db.query("SELECT * FROM billing_terms_versions WHERE version='1.13'")).rows[0];
  assert.equal(hash,approvedHash);assert.equal(app.sha256,hash);assert.equal(registry.offer_hash,hash);assert.equal(app.version,registry.version);
  assert.equal(app.effectiveDate,'3 декабря 2026 г.');
  const pages=buildAll(),pinned=buildVersionedPages();assert.equal(pages['offer.html'],pinned[`offer-v${app.version}-${hash.slice(0,12)}.html`]);
  assert.match(pages['offer.html'],/Дата публикации/);assert.doesNotMatch(pages['offer.html'],/Дата вступления/);
  assert.deepEqual((await db.query("SELECT * FROM billing_terms_versions WHERE version='1.8'")).rows,before);
  assert.deepEqual((await db.query('SELECT * FROM billing_live_settings')).rows,[{create_enabled:false,recurring_enabled:false}]);
  assert.equal(registry.fiscal_text,'Existing fiscal consent');
  const active=(await db.query("SELECT version FROM billing_terms_versions WHERE effective_at<='2026-12-13 00:00+03' ORDER BY effective_at DESC,version DESC LIMIT 1")).rows;
  assert.equal(active[0].version,'1.13');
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
