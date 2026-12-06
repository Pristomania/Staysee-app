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
  assert.deepEqual((await db.query("SELECT DISTINCT tier FROM product_usage_daily WHERE action LIKE 'server.voice.%'")).rows,[{tier:'unknown'}],'no frozen tier is unknown, not current tariff');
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
test('bounded report groups tariff totals in SQL and never returns private detail or raw daily rows',async()=>{
 const db=await usageDatabase();try{
  assert.ok((await db.query("SELECT to_regprocedure('public.admin_product_usage_v2(date,date,jsonb)') f")).rows[0].f,'missing bounded report');
  await db.exec(`INSERT INTO product_usage_daily(day,screen,action,outcome,topic,example,tier,device,technical,amount,users) VALUES
  (current_date,'conversation-guide','guide.copy','click','tired','rest','basic','phone',false,2,'{"1":2}'),
  (current_date,'conversation-guide','guide.copy','click','worries','sleep','premium','phone',false,3,'{"1":2}');`);
  const raw=(await db.query("SELECT public.admin_product_usage_v2(current_date,current_date,'{}') r")).rows[0].r;
  assert.equal(raw.rows.find(r=>r.axis==='total').clicks,5);
  assert.deepEqual(raw.rows.find(r=>r.axis==='total').users,{'1':2},'people are unioned, not added by tariff');
  assert.deepEqual(raw.rows.filter(r=>r.axis==='tiers').map(r=>[r.tier,r.clicks]).sort(),[['basic',2],['premium',3]]);
  assert.doesNotMatch(JSON.stringify(raw),/tired|worries|rest|sleep/);
  for(const role of ['anon','authenticated'])assert.equal((await db.query(`SELECT has_function_privilege('${role}','public.admin_product_usage_v2(date,date,jsonb)','EXECUTE') allowed`)).rows[0].allowed,false);
  await assert.rejects(db.query("SELECT public.admin_product_usage_v2(current_date-90,current_date,'{}')"),/invalid_usage_range/);
  await assert.rejects(db.query("SELECT public.admin_product_usage_v2(current_date,current_date,'{\"arbitrary\":true}')"),/invalid_usage_filters/);
 }finally{await db.close();}
});
test('high-cardinality report fails explicitly rather than returning truncated success',async()=>{
 const db=await usageDatabase();try{
  await db.exec(`INSERT INTO product_usage_daily(day,screen,action,outcome,tier,device,technical,amount)
    SELECT current_date,'chat','synthetic.'||i,'click','basic','phone',false,1 FROM generate_series(1,5001) i;`);
  await assert.rejects(db.query("SELECT public.admin_product_usage_v2(current_date,current_date,'{}')"),/usage_report_too_large/);
 }finally{await db.close();}
});
test('analytics tier snapshots are erased at terminal states and abandoned snapshots expire independently',async()=>{
 const db=await usageDatabase();try{
  await db.exec(`INSERT INTO chat_turns(user_id,request_id,conversation_id,state) VALUES('${uid}','cancel-before-start','${conv}','cancelled');`);
  assert.equal((await db.query("SELECT analytics_tier FROM chat_turns WHERE request_id='cancel-before-start'")).rows[0].analytics_tier,null);
  for(const state of ['answered','failed','cancelled']){
   await db.query('INSERT INTO chat_turns(user_id,request_id,conversation_id) VALUES($1,$2,$3)',[uid,state,conv]);
   await db.query('UPDATE chat_turns SET state=$1 WHERE request_id=$1',[state]);
   assert.equal((await db.query('SELECT analytics_tier FROM chat_turns WHERE request_id=$1',[state])).rows[0].analytics_tier,null,state);
  }
  await db.exec("UPDATE chat_turns SET state='answering',started_at=clock_timestamp() WHERE request_id='failed'");
  assert.equal((await db.query("SELECT analytics_tier FROM chat_turns WHERE request_id='failed'")).rows[0].analytics_tier,'basic','a real retry captures its new operation context');
  await db.exec(`INSERT INTO chat_turns(user_id,request_id,conversation_id,started_at) VALUES('${uid}','abandoned','${conv}',clock_timestamp()-interval '10 minutes');
   UPDATE product_usage_meta SET enabled=false; SELECT public.cleanup_product_usage();`);
  assert.equal((await db.query("SELECT analytics_tier FROM chat_turns WHERE request_id='abandoned'")).rows[0].analytics_tier,null);
 }finally{await db.close();}
});
test('packed report budget is checked before constructing a multi-megabyte JSON result',async()=>{
 const db=await usageDatabase();try{
  assert.ok((await db.query("SELECT to_regprocedure('public.product_usage_report_budget(bigint,bigint)') f")).rows[0].f,'missing pre-allocation budget');
  assert.deepEqual((await db.query('SELECT public.product_usage_report_budget(500,8388609) oversized,public.product_usage_report_budget(10001,1) many,public.product_usage_report_budget(1,100) small')).rows,[{oversized:false,many:false,small:true}]);
  await db.exec(`WITH sketch AS (SELECT jsonb_object_agg(i::text,1) s FROM generate_series(0,4095) i)
    INSERT INTO product_usage_daily(day,screen,action,outcome,tier,device,technical,amount,users)
    SELECT current_date,'chat','dense.'||i,'click','basic','phone',false,1,s FROM sketch CROSS JOIN generate_series(1,150) i;`);
  await assert.rejects(db.query("SELECT public.admin_product_usage_v2(current_date,current_date,'{}')"),/usage_report_too_large/);
 }finally{await db.close();}
});
