import assert from 'node:assert/strict';
import {test} from 'node:test';
import {setup,uid,chat,value} from './lib/conversation-safety-test-db.mjs';
test('a cancelled abandoned safety turn is refunded after the worker grace once, while live/answered turns are untouched',async()=>{
 const db=await setup();try{
  await db.exec(`CREATE TABLE returned_turns(owner uuid,from_pack boolean);
   CREATE FUNCTION public.give_back_ai_turn(p_user_id uuid,p_from_pack boolean,p_pictures integer,p_file_request uuid) RETURNS void LANGUAGE sql AS $$INSERT INTO public.returned_turns VALUES(p_user_id,p_from_pack)$$;`);
  await db.query(`INSERT INTO chat_turns(user_id,request_id,conversation_id,state,from_pack,started_at) VALUES
   ($1,'old-cancelled',$2,'cancelled',false,now()-interval '9 minutes'),
   ($1,'live-cancelled',$2,'cancelled',false,now()-interval '1 minute'),
   ($1,'saved-answer',$2,'answered',false,now()-interval '9 minutes')`,[uid,chat]);
  assert.equal(await value(db,'select begin_chat_turn($1,$2,$3) as value',[uid,'next-request',chat]),'new');
  assert.equal(await value(db,'select count(*)::int as value from returned_turns'),1);
  assert.equal(await value(db,"select state as value from chat_turns where request_id='old-cancelled'"),'failed');
  await value(db,'select begin_chat_turn($1,$2,$3) as value',[uid,'another-request',chat]);
  assert.equal(await value(db,'select count(*)::int as value from returned_turns'),1);
  assert.equal(await value(db,"select state as value from chat_turns where request_id='live-cancelled'"),'cancelled');
  assert.equal(await value(db,'select begin_chat_turn($1,$2,$3) as value',[uid,'live-cancelled',chat]),'cancelled');
  assert.equal(await value(db,"select state as value from chat_turns where request_id='live-cancelled'"),'cancelled','retry preserves the outstanding reservation for recovery');
  assert.equal(await value(db,"select state as value from chat_turns where request_id='saved-answer'"),'answered');
 }finally{await db.close();}
});
