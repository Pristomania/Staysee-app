import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {after,before,describe,it} from 'node:test';
import {createClient,type SupabaseClient} from '@supabase/supabase-js';
import {adminClient,createConversation,createUser,deleteUser,must} from './helpers.ts';

describe('conversation-local safety on real PostgreSQL/PostgREST',{skip:!process.env.SUPABASE_ANON_KEY},()=>{
 let admin:SupabaseClient,person:string,other:string,chat:string,second:string,client:SupabaseClient;
 const rpc=(name:string,args:Record<string,unknown>)=>must(admin.rpc(name,args),name);
 const load=()=>rpc('load_conversation_safety_from_api',{p_user_id:person,p_conversation_id:chat});
 before(async()=>{
  admin=adminClient();person=await createUser(admin,'safety');other=await createUser(admin,'safety-other');
  chat=await createConversation(admin,person);second=await createConversation(admin,person);
  const password='Synthetic-safety-db-183!';const account=await admin.auth.admin.updateUserById(person,{password});assert.ifError(account.error);
  client=createClient(process.env.SUPABASE_URL!,process.env.SUPABASE_ANON_KEY!,{auth:{persistSession:false,autoRefreshToken:false}});
  assert.ifError((await client.auth.signInWithPassword({email:account.data.user!.email!,password})).error);
 });
 after(async()=>{if(person)await deleteUser(admin,person);if(other)await deleteUser(admin,other);});
 it('is off until a server-saved pair, and never shared by owner or conversation',async()=>{
  assert.equal((await load() as {state:{status:string}}).state.status,'normal');
  assert.ok((await admin.rpc('load_conversation_safety_from_api',{p_user_id:other,p_conversation_id:chat})).error);
  const request=randomUUID();await rpc('begin_chat_turn',{p_user_id:person,p_request_id:request,p_conversation_id:chat});
  const args={p_user_id:person,p_request_id:request,p_user_content:'synthetic user',p_ai_content:'synthetic reply',p_sent_at:new Date().toISOString(),p_safety:{conversationId:chat,expectedRevision:0,state:{conversationId:chat,revision:1,status:'open',signalMessageId:'@current',lastClarifyMessageId:null,lastAssessedMessageId:'@current'}}};
  assert.equal((await rpc('complete_chat_turn_with_safety',args) as {safetyApplied:boolean}).safetyApplied,true);
  assert.equal((await rpc('complete_chat_turn_with_safety',args) as {duplicate:boolean}).duplicate,true);
  assert.equal((await load() as {state:{revision:number}}).state.revision,1);
  assert.equal((await rpc('load_conversation_safety_from_api',{p_user_id:person,p_conversation_id:second}) as {state:{status:string}}).state.status,'normal');
  assert.ok((await client.rpc('complete_chat_turn_with_safety',args)).error);
  assert.ok((await client.from('conversation_safety_states').select('*')).error);
 });
 it('own export survives memory-only clearing and vanishes on conversation deletion',async()=>{
  await rpc('delete_all_memory_v3_dialogue_data',{p_user_id:person});
  const rows=await must(client.rpc('export_my_conversation_safety'),'export') as Array<{conversationId:string}>;
  assert.deepEqual(rows.map(r=>r.conversationId),[chat]);
  await must(admin.from('conversations').delete().eq('id',chat),'delete conversation');
  assert.deepEqual(await must(client.rpc('export_my_conversation_safety'),'export after deletion'),[]);
 });
});
