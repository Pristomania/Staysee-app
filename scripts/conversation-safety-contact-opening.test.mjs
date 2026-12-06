import assert from 'node:assert/strict';
import {test} from 'node:test';
import {setup,uid,chat,value,load,complete} from './lib/conversation-safety-test-db.mjs';
const open=async(db,id)=>{await db.query("insert into chat_turns(user_id,request_id,conversation_id,state) values($1,$2,$3,'answering') on conflict do nothing",[uid,id,chat]);return value(db,'select complete_chat_turn_opening_safety($1,$2,$3,$4,clock_timestamp()) as value',[uid,id,'synthetic user','Позвони 112.']);};
const hint=db=>value(db,"select metadata->'conversationSafetyOpen' as value from conversations where id=$1",[chat]);
test('contacts open with the saved pair, synchronized hint and current-user source; retry cannot reopen a cleared turn',async()=>{
 const db=await setup();try{
  assert.equal((await open(db,'contact-request')).turn,'saved');const first=await load(db);assert.equal(first.state.status,'open');assert.equal(await hint(db),true);
  const source=first.messages.find(m=>m.id===first.state.signalMessageId);assert.equal(source.role,'user');assert.equal(source.content,'synthetic user');
  await complete(db,'clear-request',1,'normal');assert.equal(await hint(db),false);
  assert.equal((await open(db,'contact-request')).duplicate,true);assert.equal((await load(db)).state.status,'normal');
  await open(db,'new-contacts');assert.equal((await load(db)).state.revision,3);assert.equal(await hint(db),true);
  assert.equal(await value(db,'select count(*)::int as value from messages'),6);
  for(const role of['anon','authenticated'])assert.equal(await value(db,"select has_function_privilege($1,'public.complete_chat_turn_opening_safety(uuid,text,text,text,timestamptz)','EXECUTE') as value",[role]),false);
 }finally{await db.close();}
});
test('the existing metadata read carries an integrity-protected hint; editing metadata cannot suppress or create an episode',async()=>{
 const db=await setup();try{
  await db.query(`update conversations set metadata='{"conversationSafetyOpen":true,"other":7}' where id=$1`,[chat]);assert.equal(await hint(db),false);
  await open(db,'open-metadata');await db.query(`update conversations set metadata='{"other":8}' where id=$1`,[chat]);assert.equal(await hint(db),true);
  assert.equal(await value(db,"select (metadata->>'other')::int as value from conversations where id=$1",[chat]),8);
  await db.query("delete from conversation_safety_states where conversation_id=$1",[chat]);assert.equal(await hint(db),false);
 }finally{await db.close();}
});
test('a contact-bearing cancelled turn saves neither pair nor status; opening cannot replace a live source',async()=>{
 const db=await setup();try{
  await db.query("insert into chat_turns(user_id,request_id,conversation_id,state) values($1,'cancelled-contact',$2,'cancelled')",[uid,chat]);
  assert.equal((await open(db,'cancelled-contact')).turn,'cancelled');assert.equal((await load(db)).state.status,'normal');
  await open(db,'first-contact');const source=(await load(db)).state.signalMessageId;
  await open(db,'more-contacts');assert.equal((await load(db)).state.signalMessageId,source);assert.equal((await load(db)).state.revision,1);
 }finally{await db.close();}
});
