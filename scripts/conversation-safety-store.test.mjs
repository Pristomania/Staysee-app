import assert from 'node:assert/strict';
import {test} from 'node:test';
import {setup,uid,other,chat,value,load,nextState,complete} from './lib/conversation-safety-test-db.mjs';
test('no state is created by a read; owner scope and direct mutation roles remain closed',async()=>{
 const db=await setup();try{assert.equal((await load(db)).state.status,'normal');assert.equal(await value(db,'select count(*)::int as value from conversation_safety_states'),0);
 await assert.rejects(load(db,other),/conversation_unavailable/);
 for(const role of ['anon','authenticated','service_role'])assert.equal(await value(db,"select has_table_privilege($1,'conversation_safety_states','INSERT') as value",[role]),false);
 assert.equal(await value(db,"select has_function_privilege('authenticated','public.load_conversation_safety_from_api(uuid,uuid)','EXECUTE') as value"),false);
 }finally{await db.close();}
});
test('saved pair and state commit together, map current evidence, and retry is idempotent',async()=>{
 const db=await setup();try{const r=await complete(db,'request-1',0);assert.equal(r.turn,'saved');assert.equal(r.safetyApplied,true);
 const first=await load(db);assert.equal(first.state.status,'open');assert.equal(first.state.revision,1);assert.equal(first.messages.find(m=>m.id===first.state.signalMessageId).role,'user');
 await complete(db,'request-1',0);assert.equal((await load(db)).state.revision,1);assert.equal(await value(db,'select count(*)::int as value from messages'),2);
 }finally{await db.close();}
});
test('cancelled turns and stale clear cannot remove a newer open episode',async()=>{
 const db=await setup();try{await complete(db,'request-1',0);const cancelled=await complete(db,'request-cancel',1,'normal',true);assert.equal(cancelled.turn,'cancelled');
 await complete(db,'request-2',1);await assert.rejects(complete(db,'request-old-clear',1,'normal'),/stale_safety_revision/);const r=await load(db);assert.equal(r.state.status,'open');assert.equal(r.state.revision,2);
 }finally{await db.close();}
});

test('a newer unresolved turn after an older clear rolls back on CAS conflict, then saves from fresh assessment',async()=>{
 const db=await setup();try{
  await complete(db,'initial',0);await complete(db,'older-clear',1,'normal');
  await assert.rejects(complete(db,'newer-danger',1,'open'),/stale_safety_revision/);
  assert.equal(await value(db,"select count(*)::int as value from messages where client_message_id='newer-danger'"),0);
  assert.equal((await load(db)).state.status,'normal');
  const saved=await complete(db,'newer-danger',2,'open');assert.equal(saved.safetyApplied,true);assert.equal((await load(db)).state.status,'open');
 }finally{await db.close();}
});
test('clear retains only ordinary bookkeeping, export is own-scoped, memory clearing does not delete state',async()=>{
 const db=await setup();try{await complete(db,'request-1',0);await db.exec('CREATE TABLE ordinary_memory(id int);DELETE FROM ordinary_memory;');assert.equal((await load(db)).state.status,'open');
 await complete(db,'request-clear',1,'normal');const r=await load(db);assert.equal(r.state.status,'normal');assert.equal(r.state.signalMessageId,null);
 await db.query("select set_config('request.jwt.claim.sub',$1,false)",[uid]);const exported=await value(db,'select export_my_conversation_safety() as value');assert.equal(exported.length,1);
 await db.query("select set_config('request.jwt.claim.sub',$1,false)",[other]);assert.deepEqual(await value(db,'select export_my_conversation_safety() as value'),[]);
 await db.query('delete from conversations where id=$1',[chat]);assert.equal(await value(db,'select count(*)::int as value from conversation_safety_states'),0);
 }finally{await db.close();}
});

test('foreign and assistant evidence roll back the entire pair, malformed state is rejected',async()=>{
 const db=await setup();try{
  const second='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';await db.query('insert into conversations(id,user_id) values($1,$2)',[second,other]);
  const foreign=await value(db,"insert into messages(conversation_id,sender,content) values($1,'user','synthetic') returning id as value",[second]);
  const assistant=await value(db,"insert into messages(conversation_id,sender,content) values($1,'ai','synthetic') returning id as value",[chat]);
  for(const [index,patch] of [{signalMessageId:foreign},{signalMessageId:assistant},{status:null},{lastAssessedMessageId:null}].entries()){
   const req='invalid-'+index;await db.query("insert into chat_turns values($1,$2,$3,'answering',null)",[uid,req,chat]);
   await assert.rejects(value(db,'select complete_chat_turn_with_safety($1,$2,$3,$4,clock_timestamp(),$5) as value',[uid,req,'synthetic','synthetic',{conversationId:chat,expectedRevision:0,state:{...nextState('open',1),...patch}}]));
   assert.equal(await value(db,'select count(*)::int as value from messages where client_message_id=$1',[req]),0);
   assert.equal(await value(db,'select state as value from chat_turns where request_id=$1',[req]),'answering');
  }
 }finally{await db.close();}
});

test('source survives the forty-message window without leaking a different chat; account deletion cascades',async()=>{
 const db=await setup();try{
  await complete(db,'first',0);const initial=(await load(db)).state.signalMessageId;
  await db.query("insert into messages(conversation_id,sender,content) select $1,case when i%2=0 then 'user' else 'ai' end,'synthetic filler' from generate_series(1,44) i",[chat]);
  const snapshot=await load(db);assert.equal(snapshot.messages.length,41);assert.ok(snapshot.messages.some(m=>m.id===initial));
  for(const role of ['anon','authenticated'])assert.equal(await value(db,"select has_function_privilege($1,'public.complete_chat_turn_with_safety(uuid,text,text,text,timestamptz,jsonb)','EXECUTE') as value",[role]),false);
  await db.query('delete from auth.users where id=$1',[uid]);assert.equal(await value(db,'select count(*)::int as value from conversation_safety_states'),0);
 }finally{await db.close();}
});

test('out-of-order saved turn cannot overwrite the latest conversation state',async()=>{
 const db=await setup();try{
  await complete(db,'newer',0);await db.query("insert into chat_turns values($1,'late',$2,'answering',null)",[uid,chat]);
  const result=await value(db,"select complete_chat_turn_with_safety($1,'late','synthetic','synthetic','2020-01-01'::timestamptz,$2) as value",[uid,{conversationId:chat,expectedRevision:1,state:nextState('normal',2)}]);
  assert.equal(result.stale,true);assert.equal(result.turn,'saved');assert.equal((await load(db)).state.status,'open');
 }finally{await db.close();}
});

test('a failed optional-state transaction can save its reply without changing state; fallback is owner-scoped and idempotent',async()=>{
 const db=await setup();try{
  await complete(db,'first',0);const before=(await load(db)).state;
  await db.query("insert into chat_turns values($1,'degraded',$2,'answering',null)",[uid,chat]);
  const bad={conversationId:chat,expectedRevision:1,state:{...nextState('open',2),lastAssessedMessageId:null}};
  await assert.rejects(value(db,"select complete_chat_turn_with_safety($1,'degraded','synthetic','ready reply',clock_timestamp(),$2) as value",[uid,bad]),/invalid_safety_evidence/);
  for(let n=0;n<2;n++)assert.equal((await value(db,"select complete_chat_turn_preserving_safety($1,'degraded','synthetic','ready reply',clock_timestamp()) as value",[uid])).turn,'saved');
  assert.deepEqual((await load(db)).state,before);
  assert.equal(await value(db,"select count(*)::int as value from messages where client_message_id='degraded'"),2);
  await db.query('update profiles set room_deletion_requested_at=clock_timestamp() where id=$1',[uid]);
  await assert.rejects(value(db,"select complete_chat_turn_preserving_safety($1,'degraded','synthetic','ready reply',clock_timestamp()) as value",[uid]),/conversation_unavailable/);
  for(const role of ['anon','authenticated'])assert.equal(await value(db,"select has_function_privilege($1,'public.complete_chat_turn_preserving_safety(uuid,text,text,text,timestamptz)','EXECUTE') as value",[role]),false);
 }finally{await db.close();}
});

test('the existing null-id export gives a versioned own-data envelope, never a partial-data success',async()=>{
 const db=await setup();try{
  await complete(db,'first',0);await db.query("select set_config('request.jwt.claim.sub',$1,false)",[uid]);
  const packet=await value(db,'select export_my_conversation(null) as value');assert.equal(packet.conversationSafetyVersion,1);assert.equal(packet.conversationSafety.length,1);
  await db.query("select set_config('request.jwt.claim.sub',$1,false)",[other]);assert.deepEqual((await value(db,'select export_my_conversation(null) as value')).conversationSafety,[]);
 }finally{await db.close();}
});
