import test from'node:test';import assert from'node:assert/strict';import{readFileSync,existsSync}from'node:fs';
import{recurringDatabase,uid,other}from'./lib/recurring-billing-test-db.mjs';
const migration=new URL('../supabase/migrations/20261205020000_174_billing_mail_recipient_policy.sql',import.meta.url);
async function setup(){
 const db=await recurringDatabase();await db.exec('ALTER TABLE auth.users ENABLE ROW LEVEL SECURITY');
 if(existsSync(migration))await db.exec(readFileSync(migration,'utf8'));return db;
}
const recipients=async db=>{await db.exec('SET ROLE staysee_billing_worker');try{return(await db.query('SELECT id,email FROM auth.users ORDER BY id')).rows;}finally{await db.exec('RESET ROLE');}};
async function queued(db,user=uid,channel='customer_email'){
 return(await db.query("INSERT INTO billing_notification_outbox(channel,event,dedupe_key,user_id,lease_token,leased_until,attempts) VALUES($1,'renewal_reminder',gen_random_uuid()::text,$2,gen_random_uuid(),clock_timestamp()+interval '1 minute',1) RETURNING id",[channel,user])).rows[0].id;
}
test('worker sees only the currently leased customer recipient, not unrelated auth accounts',async()=>{
 const db=await setup();try{assert.deepEqual(await recipients(db),[]);await queued(db);const rows=await recipients(db);assert.equal(rows.length,1);assert.equal(rows[0].id,uid);assert.equal(rows[0].email,'fictional@example.invalid');assert.ok(rows.every(r=>r.id!==other));}finally{await db.close();}
});
test('delivered, unleased, expired lease or owner-channel notice gives no recipient access',async()=>{
 const db=await setup();try{
  const id=await queued(db);assert.equal((await recipients(db)).length,1);
  await db.query('UPDATE billing_notification_outbox SET lease_token=NULL WHERE id=$1',[id]);assert.deepEqual(await recipients(db),[]);
  await db.query("UPDATE billing_notification_outbox SET lease_token=gen_random_uuid(),leased_until=clock_timestamp()-interval '1 second' WHERE id=$1",[id]);assert.deepEqual(await recipients(db),[]);
  await db.query("UPDATE billing_notification_outbox SET leased_until=clock_timestamp()+interval '1 minute',delivered_at=clock_timestamp() WHERE id=$1",[id]);assert.deepEqual(await recipients(db),[]);
  await queued(db,other,'owner_email');assert.deepEqual(await recipients(db),[]);
 }finally{await db.close();}
});
test('deleted recipient stays hidden; auth password columns and writes are still forbidden',async()=>{
 const db=await setup();try{
  await db.exec("ALTER TABLE auth.users ADD COLUMN encrypted_password text DEFAULT 'fictional-hash'");
  await queued(db);await db.exec('SET ROLE staysee_billing_worker');
  await assert.rejects(db.query('SELECT encrypted_password FROM auth.users'),/permission denied/);
  await assert.rejects(db.query("UPDATE auth.users SET email='attacker@example.invalid'"),/permission denied/);await db.exec('RESET ROLE');
  await db.query('UPDATE profiles SET room_deletion_requested_at=clock_timestamp() WHERE id=$1',[uid]);assert.deepEqual(await recipients(db),[]);
 }finally{await db.close();}
});
