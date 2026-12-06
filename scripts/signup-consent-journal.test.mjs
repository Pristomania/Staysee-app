import test from 'node:test';import assert from 'node:assert/strict';import{readFileSync,existsSync}from'node:fs';import{PGlite}from'@electric-sql/pglite';
const migration=new URL('../supabase/migrations/20261206090000_189_signup_consent_journal.sql',import.meta.url);
const good={consents:{terms:{version:'1',sha256:'a'.repeat(64)},pd_processing:{version:'1',sha256:'b'.repeat(64)},age_18:{version:'1',sha256:'c'.repeat(64)}}};
async function setup(){const db=new PGlite();await db.exec(`CREATE ROLE anon;CREATE ROLE authenticated;CREATE ROLE service_role;CREATE SCHEMA auth;CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$SELECT NULL::uuid$$;CREATE TABLE auth.users(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),raw_user_meta_data jsonb NOT NULL DEFAULT '{}'::jsonb);`);for(const n of['20261030120000_084_user_consents.sql','20261111100000_094_age_confirmation_consent.sql'])await db.exec(readFileSync(new URL('../supabase/migrations/'+n,import.meta.url),'utf8'));if(existsSync(migration))await db.exec(readFileSync(migration,'utf8'));return db;}
const insert=(db,data)=>db.query('INSERT INTO auth.users(raw_user_meta_data) VALUES($1) RETURNING id',[JSON.stringify(data)]);
test('supplied partial/malformed consent cannot silently leave a new identity with missing journal rows',async()=>{
 const db=await setup();try{
  for(const data of[{consents:null},{consents:[]},{consents:{}},{consents:{terms:good.consents.terms}},{consents:{...good.consents,age_18:false}}])await assert.rejects(insert(db,data),/signup_consents_invalid/);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM auth.users')).rows[0].n,0);
 }finally{await db.close();}
});
test('journal storage failure rolls back identity creation, rather than inventing successful acceptance',async()=>{
 const db=await setup();try{
  await db.exec(`CREATE FUNCTION public.fixture_journal_failure() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN RAISE EXCEPTION 'fixture_journal_failure';END$$;CREATE TRIGGER fixture_journal_failure BEFORE INSERT ON user_consents FOR EACH ROW EXECUTE FUNCTION public.fixture_journal_failure();`);
  await assert.rejects(insert(db,good),/fixture_journal_failure/);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM auth.users')).rows[0].n,0);
 }finally{await db.close();}
});
test('valid supplied proofs are recorded once each; private administrative omission creates no fictional consents',async()=>{
 const db=await setup();try{
  await insert(db,{});assert.equal((await db.query('SELECT count(*)::int AS n FROM user_consents')).rows[0].n,0);
  await insert(db,good);assert.deepEqual((await db.query('SELECT consent_type FROM user_consents ORDER BY consent_type')).rows.map(x=>x.consent_type),['age_18','pd_processing','terms']);
 }finally{await db.close();}
});

test('supplied signup versions cannot be blank, whitespace or malformed numeric revisions',async()=>{
 const db=await setup();try{
  for(const version of[' ','\t','1..2','.1','1.','version-one']){
   const data=structuredClone(good);data.consents.age_18.version=version;
   await assert.rejects(insert(db,data),/signup_consents_invalid/);
  }
  assert.equal((await db.query('SELECT count(*)::int AS n FROM auth.users')).rows[0].n,0);
 }finally{await db.close();}
});
