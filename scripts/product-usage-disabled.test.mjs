import assert from 'node:assert/strict';import test from 'node:test';import{readFileSync}from'node:fs';import{PGlite}from'@electric-sql/pglite';
const migration=readFileSync(new URL('../supabase/migrations/20261130180000_128_product_usage.sql',import.meta.url),'utf8');
async function database(){const db=new PGlite();await db.exec(`CREATE ROLE anon;CREATE ROLE authenticated;CREATE ROLE service_role;CREATE SCHEMA auth;CREATE TABLE auth.users(id uuid PRIMARY KEY,created_at timestamptz DEFAULT clock_timestamp());CREATE TABLE profiles(id uuid PRIMARY KEY);CREATE TABLE user_usage_tiers(user_id uuid,tier text,access_source text,paid_access_until timestamptz);CREATE TABLE account_labels(key text,cost_class text);CREATE TABLE account_label_assignments(user_id uuid,label_key text);CREATE TABLE conversations(id uuid PRIMARY KEY,user_id uuid);CREATE TABLE messages(id uuid PRIMARY KEY,conversation_id uuid,sender text);CREATE TABLE billing_live_orders(id uuid PRIMARY KEY,user_id uuid,status text);`);await db.exec(migration);return db;}
const uid='11111111-1111-4111-8111-111111111111',cid='22222222-2222-4222-8222-222222222222';
test('disabled collection has no start date and business writes do not record individual analytics flags',async()=>{const db=await database();try{
 const meta=(await db.query('select * from product_usage_meta')).rows[0];assert.equal(meta.started_at,null);
 await db.query('INSERT INTO auth.users(id) VALUES($1)',[uid]);await db.query('INSERT INTO profiles(id) VALUES($1)',[uid]);await db.query('UPDATE profiles SET usage_had_conversation=false,usage_had_message=false WHERE id=$1',[uid]);
 await db.query('INSERT INTO conversations VALUES($1,$2)',[cid,uid]);await db.query("INSERT INTO messages VALUES(gen_random_uuid(),$1,'user')",[cid]);await db.query("INSERT INTO billing_live_orders(id,user_id,status) VALUES(gen_random_uuid(),$1,'pending')",[uid]);await db.exec("UPDATE billing_live_orders SET status='applied'");
 assert.deepEqual((await db.query('select usage_had_conversation,usage_had_message from profiles')).rows[0],{usage_had_conversation:false,usage_had_message:false});assert.equal((await db.query('select usage_recorded from billing_live_orders')).rows[0].usage_recorded,false);
 assert.equal((await db.query('select count(*)::int as n from product_usage_daily')).rows[0].n,0);
}finally{await db.close();}});
test('actual activation starts a continuous epoch and excludes old accounts; reactivation starts a new epoch',async()=>{const db=await database();try{
 await db.query('INSERT INTO auth.users(id) VALUES($1)',[uid]);await db.query('INSERT INTO profiles(id) VALUES($1)',[uid]);await db.exec('UPDATE product_usage_meta SET enabled=true');
 const first=(await db.query('select started_at,continuous_since from product_usage_meta')).rows[0];assert.ok(first.started_at);assert.ok(first.continuous_since);
 await db.query('INSERT INTO conversations VALUES($1,$2)',[cid,uid]);assert.equal((await db.query("select count(*)::int as n from product_usage_daily where action='server.first_conversation'")).rows[0].n,0);
 await db.exec('UPDATE product_usage_meta SET enabled=false');assert.equal((await db.query('select continuous_since from product_usage_meta')).rows[0].continuous_since,null);
 await db.exec('UPDATE product_usage_meta SET enabled=true');const next=(await db.query('select started_at,continuous_since from product_usage_meta')).rows[0];assert.deepEqual(next.started_at,first.started_at);assert.ok(new Date(next.continuous_since)>=new Date(first.continuous_since));
}finally{await db.close();}});
