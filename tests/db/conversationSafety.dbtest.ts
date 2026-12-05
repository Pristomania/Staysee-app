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
 it('the stable export includes scoped metadata, including uppercase UUIDs and the capability envelope',async()=>{
  const one=await must(client.rpc('export_my_conversation',{p_conversation_id:chat.toUpperCase()}),'single export') as {conversationSafetyVersion:number;conversationSafety:Array<{conversationId:string}>;messages:unknown[]};
  assert.equal(one.conversationSafetyVersion,1);assert.deepEqual(one.conversationSafety.map(r=>r.conversationId),[chat]);assert.equal(one.messages.length,2);
  const all=await must(client.rpc('export_my_conversation',{p_conversation_id:null}),'export envelope') as {conversationSafetyVersion:number;conversationSafety:Array<{conversationId:string}>};
  assert.equal(all.conversationSafetyVersion,1);assert.deepEqual(all.conversationSafety.map(r=>r.conversationId),[chat]);
  const foreign=await createConversation(admin,other);assert.equal(await must(client.rpc('export_my_conversation',{p_conversation_id:foreign}),'foreign export'),null);
 });
 it('two parallel first saves cannot both update revision zero',async()=>{
  const fresh=await createConversation(admin,person);const ids=[randomUUID(),randomUUID()];
  for(const id of ids)await rpc('begin_chat_turn',{p_user_id:person,p_request_id:id,p_conversation_id:fresh});
  const saved=await Promise.all(ids.map((id,i)=>admin.rpc('complete_chat_turn_with_safety',{
   p_user_id:person,p_request_id:id,p_user_content:'synthetic '+i,p_ai_content:'synthetic response',p_sent_at:new Date(Date.now()+i).toISOString(),
   p_safety:{conversationId:fresh,expectedRevision:0,state:{conversationId:fresh,revision:1,status:'open',signalMessageId:'@current',lastClarifyMessageId:null,lastAssessedMessageId:'@current'}},
  })));
  assert.equal(saved.filter(r=>!r.error&&r.data?.safetyApplied===true).length,1);
  assert.equal((await rpc('load_conversation_safety_from_api',{p_user_id:person,p_conversation_id:fresh}) as {state:{revision:number}}).state.revision,1);
  await must(admin.from('conversations').delete().eq('id',fresh),'remove parallel fixture');
 });
 it('a reply-only fallback racing the optional saver keeps one pair and does not charge quota again',async()=>{
  const request=randomUUID();await rpc('begin_chat_turn',{p_user_id:person,p_request_id:request,p_conversation_id:second});
  await must(admin.from('user_usage_tiers').update({period_requests_used:5}).eq('user_id',person).select('user_id'),'nonzero quota fixture');
  const before=await must(admin.from('user_usage_tiers').select('period_requests_used').eq('user_id',person).single(),'quota before');
  const args={p_user_id:person,p_request_id:request,p_user_content:'synthetic user',p_ai_content:'ready synthetic reply',p_sent_at:new Date().toISOString()};
  const replies=await Promise.all([
   admin.rpc('complete_chat_turn_with_safety',{...args,p_safety:{conversationId:second,expectedRevision:0,state:{conversationId:second,revision:1,status:'open',signalMessageId:'@current',lastClarifyMessageId:null,lastAssessedMessageId:null}}}),
   admin.rpc('complete_chat_turn_preserving_safety',args),
  ]);
  assert.ifError(replies[1].error);assert.equal(replies[1].data.turn,'saved');
  const pair=await must(admin.from('messages').select('sender,content').eq('conversation_id',second).eq('client_message_id',request),'saved pair');assert.equal(pair.length,2);
  assert.equal((await rpc('load_conversation_safety_from_api',{p_user_id:person,p_conversation_id:second}) as {state:{status:string}}).state.status,'normal');
  assert.deepEqual(await must(admin.from('user_usage_tiers').select('period_requests_used').eq('user_id',person).single(),'quota after'),before);
  assert.ok((await client.rpc('complete_chat_turn_preserving_safety',args)).error);
 });
 it('own export survives memory-only clearing and vanishes on conversation deletion',async()=>{
  await rpc('delete_all_memory_v3_dialogue_data',{p_user_id:person});
  const rows=await must(client.rpc('export_my_conversation_safety'),'export') as Array<{conversationId:string}>;
  assert.deepEqual(rows.map(r=>r.conversationId),[chat]);
  await must(admin.from('conversations').delete().eq('id',chat),'delete conversation');
  assert.deepEqual(await must(client.rpc('export_my_conversation_safety'),'export after deletion'),[]);
 });
});
