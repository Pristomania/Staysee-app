import test from'node:test';import assert from'node:assert/strict';import{readFileSync,existsSync}from'node:fs';import{PGlite}from'@electric-sql/pglite';
const migration=new URL('../supabase/migrations/20261203150000_159_email_marketing_preferences.sql',import.meta.url),uid='11111111-1111-4111-8111-111111111111',other='22222222-2222-4222-8222-222222222222',fresh='33333333-3333-4333-8333-333333333333';
const proof={accepted:true,version:'1',sha256:'a07a8722b2b2594d16a38e8d03023f94a375f7dba51783ac8ea6055ed6c3a373'};
async function database(){assert.ok(existsSync(migration),'missing voluntary email marketing migration');const db=new PGlite();await db.exec(`CREATE ROLE anon;CREATE ROLE authenticated;CREATE ROLE service_role BYPASSRLS;CREATE SCHEMA auth;CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;CREATE TABLE auth.users(id uuid PRIMARY KEY,email text,email_confirmed_at timestamptz,raw_user_meta_data jsonb DEFAULT '{}');CREATE TABLE public.profiles(id uuid PRIMARY KEY,room_deletion_requested_at timestamptz);INSERT INTO auth.users(id,email,email_confirmed_at) VALUES('${uid}','owner@example.invalid',now()),('${other}','other@example.invalid',now());INSERT INTO profiles(id) VALUES('${uid}'),('${other}');`);await db.exec(readFileSync(migration,'utf8'));return db;}
const scalar=async(db,sql,args=[])=> (await db.query(sql,args)).rows[0].value;
async function asUser(db,fn,id=uid){await db.query("SELECT set_config('request.jwt.claim.sub',$1,false)",[id]);await db.exec('SET ROLE authenticated');try{return await fn();}finally{await db.exec('RESET ROLE');}}
const get=db=>asUser(db,()=>scalar(db,'select public.get_my_email_marketing() as value'));
const set=(db,enabled,hash=proof.sha256)=>asUser(db,()=>scalar(db,'select public.set_my_email_marketing($1,$2,$3,$4) as value',[enabled,'1',hash,'fictional browser']));
test('old accounts and unchecked/malformed signup remain unsubscribed; later metadata cannot grant consent',async()=>{
 const db=await database();try{assert.equal((await get(db)).enabled,false);assert.equal(await scalar(db,'select count(*)::int as value from public.email_marketing_events'),0);
  await db.query('insert into auth.users(id,email,raw_user_meta_data) values($1,$2,$3)',[fresh,'new@example.invalid',{consents:{email_marketing:{accepted:true,version:'1',sha256:'bad'}}}]);
  assert.equal(await scalar(db,'select count(*)::int as value from public.email_marketing_preferences'),0);
  await db.query('update auth.users set raw_user_meta_data=$1 where id=$2',[{consents:{email_marketing:proof}},uid]);assert.equal((await get(db)).enabled,false);
 }finally{await db.close();}
});
test('explicit own optin records proof; withdrawal is immediate, idempotent and not undone by stale metadata',async()=>{
 const db=await database();try{await assert.rejects(set(db,true,'b'.repeat(64)),/invalid_marketing_consent/);assert.equal((await set(db,true)).enabled,true);assert.equal((await set(db,true)).enabled,true);
  assert.equal(await scalar(db,'select count(*)::int as value from public.email_marketing_events'),1);assert.equal((await set(db,false)).enabled,false);await set(db,false);
  await db.query('update auth.users set raw_user_meta_data=$1 where id=$2',[{consents:{email_marketing:proof}},uid]);assert.equal((await get(db)).enabled,false);
  assert.equal(await scalar(db,'select count(*)::int as value from public.email_marketing_events'),2);assert.equal(await scalar(db,'select count(*)::int as value from public.email_marketing_preferences where user_id=$1',[other]),0);
 }finally{await db.close();}
});
test('signup proof works without blocking email confirmation; changing email revokes the old-address permission',async()=>{
 const db=await database();try{await db.query('insert into auth.users(id,email,raw_user_meta_data) values($1,$2,$3)',[fresh,'new@example.invalid',{consents:{email_marketing:proof,user_agent:'fixture'}}]);await db.query('insert into profiles(id) values($1)',[fresh]);
  assert.equal(await scalar(db,'select public.can_send_marketing_email($1) as value',[fresh]),false);await db.query('update auth.users set email_confirmed_at=now() where id=$1',[fresh]);assert.equal(await scalar(db,'select public.can_send_marketing_email($1) as value',[fresh]),true);
  await db.query('update auth.users set email=$1 where id=$2',['changed@example.invalid',fresh]);assert.equal(await scalar(db,'select public.can_send_marketing_email($1) as value',[fresh]),false);
  assert.equal(await scalar(db,'select count(*)::int as value from public.email_marketing_events where user_id=$1',[fresh]),2);
 }finally{await db.close();}
});
test('direct table writes, guest setters and another recipient lookup are forbidden; deletion blocks sending',async()=>{
 const db=await database();try{await set(db,true);assert.equal(await scalar(db,'select public.can_send_marketing_email($1) as value',[uid]),true);
  await assert.rejects(asUser(db,()=>db.exec('update public.email_marketing_preferences set enabled=false')),/permission denied/);
  await assert.rejects(asUser(db,()=>scalar(db,'select public.can_send_marketing_email($1) as value',[other])),/permission denied/);
  await db.exec('SET ROLE anon');try{await assert.rejects(scalar(db,'select public.set_my_email_marketing(false,null,null,null) as value'),/permission denied/);}finally{await db.exec('RESET ROLE');}
  await db.query('update profiles set room_deletion_requested_at=now() where id=$1',[uid]);assert.equal(await scalar(db,'select public.can_send_marketing_email($1) as value',[uid]),false);
  await db.query('delete from auth.users where id=$1',[uid]);assert.equal(await scalar(db,'select count(*)::int as value from public.email_marketing_events'),0);
 }finally{await db.close();}
});

test('real room-deletion entrypoint immediately erases marketing proof and retained login cannot recreate it',async()=>{
 const db=await database();try{
  await db.exec(`ALTER TABLE profiles ADD room_purge_after timestamptz,ADD cross_memory_enabled boolean;CREATE TABLE user_usage_tiers(user_id uuid);CREATE FUNCTION public._wipe_account_content(uuid) RETURNS void LANGUAGE sql AS $$SELECT$$;CREATE FUNCTION public._keep_usage_costs(uuid) RETURNS void LANGUAGE sql AS $$SELECT$$;`);
  const source=readFileSync(new URL('../supabase/migrations/20261120150000_099_keep_costs_of_deleted_accounts.sql',import.meta.url),'utf8');
  await db.exec(source.match(/CREATE OR REPLACE FUNCTION public\.request_room_deletion\(\)[\s\S]*?\$\$;/)[0]);
  await db.query('update auth.users set raw_user_meta_data=$1 where id=$2',[{consents:{email_marketing:proof,offer:{version:'fixture'}}},uid]);
  await set(db,true);await asUser(db,()=>scalar(db,'select public.request_room_deletion() as value'));
  assert.equal(await scalar(db,'select count(*)::int as value from public.email_marketing_events'),0);
  assert.equal(await scalar(db,'select count(*)::int as value from public.email_marketing_preferences'),0);
  assert.equal(await scalar(db,"select raw_user_meta_data#>'{consents,email_marketing}' is null as value from auth.users where id=$1",[uid]),true);
  assert.equal(await scalar(db,"select raw_user_meta_data#>>'{consents,offer,version}' as value from auth.users where id=$1",[uid]),'fixture');
  await assert.rejects(set(db,true),/account_deleted/);assert.equal((await get(db)).enabled,false);
 }finally{await db.close();}
});
