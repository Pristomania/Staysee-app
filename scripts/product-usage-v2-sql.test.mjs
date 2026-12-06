import assert from 'node:assert/strict';
import {test} from 'node:test';
import {usageDatabase,uid,conv} from './lib/product-usage-v2-test-db.mjs';
test('all saved user messages count once; assistants, duplicates and disabled intervals do not',async()=>{
 const db=await usageDatabase();try{
  await db.exec(`INSERT INTO messages(conversation_id,sender,client_message_id) VALUES('${conv}','user','one'),('${conv}','user','two'),('${conv}','ai','two');
  INSERT INTO messages(conversation_id,sender,client_message_id) VALUES('${conv}','user','two') ON CONFLICT DO NOTHING;`);
  assert.equal(Number((await db.query("SELECT coalesce(sum(amount),0) n FROM product_usage_daily WHERE action='server.message.saved'")).rows[0].n),2);
  await db.exec(`UPDATE product_usage_meta SET enabled=false; INSERT INTO messages(conversation_id,sender,client_message_id) VALUES('${conv}','user','three');`);
  assert.equal(Number((await db.query("SELECT sum(amount) n FROM product_usage_daily WHERE action='server.message.saved'")).rows[0].n),2);
 }finally{await db.close();}
});
test('message attribution freezes tier at turn start, not after an upgrade',async()=>{
 const db=await usageDatabase();try{
  await db.exec(`INSERT INTO chat_turns(user_id,request_id,conversation_id) VALUES('${uid}','request-123','${conv}');
  UPDATE user_usage_tiers SET tier='premium'; INSERT INTO messages(conversation_id,sender,client_message_id) VALUES('${conv}','user','request-123');`);
  assert.deepEqual((await db.query("SELECT tier,amount::int FROM product_usage_daily WHERE action='server.message.saved'")).rows,[{tier:'basic',amount:1}]);
 }finally{await db.close();}
});
test('voice records exact settled resource seconds without treating chunks as user launches',async()=>{
 const db=await usageDatabase();try{
  await db.exec(`INSERT INTO ai_usage_logs(user_id,call_kind,audio_seconds) VALUES('${uid}','voice_speech',1.25),('${uid}','voice_speech',2.75),('${uid}','voice_dictation',4.5),('${uid}','chat',99);`);
  assert.deepEqual((await db.query("SELECT action,quantity::float8,amount::int FROM product_usage_daily WHERE action LIKE 'server.voice.%' ORDER BY action")).rows,
   [{action:'server.voice.dictation.seconds',quantity:4.5,amount:0},{action:'server.voice.speech.seconds',quantity:4,amount:0}]);
 }finally{await db.close();}
});
test('voice analytics wrapper freezes server supplied tier and is unavailable to public roles',async()=>{
 const db=await usageDatabase();try{
  const signature='public.record_voice_usage_with_analytics(uuid,uuid,text,text,numeric,numeric,integer,text)';
  assert.ok((await db.query(`SELECT to_regprocedure('${signature}') f`)).rows[0].f,'missing voice context wrapper');
  await db.exec(`UPDATE user_usage_tiers SET tier='premium'; SELECT public.record_voice_usage_with_analytics('${uid}','${conv}','voice_speech','fixture',0,1.5,0,'basic');`);
  assert.deepEqual((await db.query("SELECT tier,quantity::float8 FROM product_usage_daily WHERE action='server.voice.speech.seconds'")).rows,[{tier:'basic',quantity:1.5}]);
  for(const role of ['anon','authenticated'])assert.equal((await db.query(`SELECT has_function_privilege('${role}','${signature}','EXECUTE') allowed`)).rows[0].allowed,false);
 }finally{await db.close();}
});
