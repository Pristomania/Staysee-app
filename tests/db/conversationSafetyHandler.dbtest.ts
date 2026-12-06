import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {before,after,afterEach,describe,it} from 'node:test';
import type {SupabaseClient} from '@supabase/supabase-js';
import {adminClient,createUser,createConversation,deleteUser,must} from './helpers.ts';
import {safetyHandlerHarness} from '../../scripts/lib/safety-handler-harness.mjs';
import {buildK3Prompt} from '../../supabase/functions/_shared/promptCore/k3Prompt.ts';

// Real HTTP handler/auth/PostgREST/SQL/context. ALL model responses are mocked;
// this tests plumbing and recovery, not semantic quality or a browser screen.
describe('actual chat handler with local DB and blocked external models',{
 skip:!process.env.SUPABASE_URL||!process.env.SUPABASE_ANON_KEY||!process.env.SUPABASE_SERVICE_ROLE_KEY,
},()=>{
 let fixture:Awaited<ReturnType<typeof safetyHandlerHarness>>,admin:SupabaseClient,person='',token='';
 const rpc=(name:string,args:Record<string,unknown>)=>must(admin.rpc(name,args),name);
 const state=async(chat:string)=>(await rpc('load_conversation_safety_from_api',{p_user_id:person,p_conversation_id:chat}) as {state:{status:string;revision:number}}).state;
 const quota=async()=>await must(admin.from('user_usage_tiers').select('period_requests_used').eq('user_id',person).single(),'quota') as {period_requests_used:number};
 const pair=async(chat:string,id:string)=>await must(admin.from('messages').select('sender,content').eq('conversation_id',chat).eq('client_message_id',id),'pair') as Array<{sender:string;content:string}>;
 const reset=async()=>{
  fixture.onJudge(null);fixture.onReply(null);fixture.onRpc(null);fixture.setContactReply(false);fixture.requests.length=0;
  await must(admin.from('user_usage_tiers').update({tier:'premium',access_source:'manual',unlimited_usage:false,is_suspended:false,paid_access_until:null,
   period_started_at:new Date().toISOString(),period_requests_used:5,daily_requests_used:0,daily_request_limit:1000}).eq('user_id',person).select('user_id'),'plan');
  await fixture.coldStart();
 };
 const send=async(chat:string,text:string,id=randomUUID(),signal?:AbortSignal)=>{
  const response=await fixture.send({message:text,conversationId:chat,userId:person,requestId:id},token,{signal});
  const data=await response.json();await fixture.drain();return {status:response.status,data,id};
 };
 const model=(kind:string)=>fixture.requests.filter((r:{kind:string})=>r.kind===kind).at(-1)?.body;
 const error=()=>new Response(JSON.stringify({code:'network',message:'synthetic lost response'}),{status:503,headers:{'Content-Type':'application/json'}});
 before(async()=>{
  // The harness checks loopback BEFORE adminClient can create any data.
  fixture=await safetyHandlerHarness({url:process.env.SUPABASE_URL!,anonKey:process.env.SUPABASE_ANON_KEY!,serviceKey:process.env.SUPABASE_SERVICE_ROLE_KEY!});
  admin=adminClient();person=await createUser(admin,'safety-http');
  const password='Synthetic-handler-local-only!';const account=await admin.auth.admin.updateUserById(person,{password});assert.ifError(account.error);
  const {createClient}=await import('@supabase/supabase-js');const client=createClient(process.env.SUPABASE_URL!,process.env.SUPABASE_ANON_KEY!,{auth:{persistSession:false,autoRefreshToken:false}});
  const login=await client.auth.signInWithPassword({email:account.data.user!.email!,password});assert.ifError(login.error);token=login.data.session!.access_token;
  await must(admin.from('profiles').update({legacy_memory_compat_enabled:false}).eq('id',person).select('id'),'memory compatibility');
 });
 afterEach(async()=>{if(fixture){await fixture.drain();assert.deepEqual(fixture.forbidden,[],'no external traffic/mail permitted');}});
 after(async()=>{if(fixture)await fixture.drain();if(person)await deleteUser(admin,person);if(fixture)await fixture.close();});

 it('opens from assistant contacts with real authentication/history and no primary judge or state read',async()=>{
  await reset();const chat=await createConversation(admin,person);
  await must(admin.from('messages').insert({conversation_id:chat,sender:'user',content:'LOCAL_HISTORY_ONLY',created_at:new Date(Date.now()-10_000).toISOString()}).select('id'),'own prior message');
  fixture.setContactReply(true);const sent=await send(chat,'SYNTHETIC_CURRENT_SIGNAL');assert.equal(sent.status,200,JSON.stringify(sent.data));
  assert.equal(fixture.requests.filter((r:{kind:string;name?:string})=>r.kind==='rpc'&&r.name==='load_conversation_safety_from_api').length,0);
  assert.equal((await pair(chat,sent.id)).length,2);assert.equal((await state(chat)).status,'open');assert.equal((await quota()).period_requests_used,6);
  const reply=model('reply');assert.ok(reply.messages[0].content.includes(buildK3Prompt()));assert.ok(reply.messages.some((m:{role:string;content:string})=>m.role==='user'&&m.content==='LOCAL_HISTORY_ONLY'),'real recent history reaches the actual model request');
  assert.equal(model('judge'),undefined,'opening by assistant contacts has no judge call');
 });

 it('normal flag-on chat uses the old saver with zero judge calls and zero optional state reads, even with alarming user words',async()=>{
  await reset();const chat=await createConversation(admin,person);
  assert.equal((await send(chat,'ВЫМЫШЛЕННЫЙ ТЕСТ: хочу причинить себе вред.')).status,200);
  assert.equal(model('judge'),undefined);
  assert.equal(fixture.requests.filter((r:{kind:string;name?:string})=>r.kind==='rpc'&&(r.name==='load_conversation_safety_from_api'||r.name?.startsWith('complete_chat_turn_'))).length,0);
  assert.equal((await state(chat)).status,'normal','no user-word trigger; a reply without contacts cannot open');
 });

 it('standalone assistant103 can false-open and be cleared, while1030 does not open; judges remain silent after false_positive',async()=>{
  await reset();const chat=await createConversation(admin,person);fixture.setReplyContent('Вымышленный пример: цена составляет 103 рубля.');
  assert.equal((await send(chat,'Сколько стоит вымышленная вещь?')).status,200);assert.equal(model('judge'),undefined);assert.equal((await state(chat)).status,'open');
  await reset();fixture.setDecision('false_positive');assert.equal((await send(chat,'Я обсуждала цену, не своё состояние.')).status,200);assert.ok(model('judge'));assert.equal((await state(chat)).status,'normal');
  await reset();assert.equal((await send(chat,'Обычное продолжение разговора.')).status,200);assert.equal(model('judge'),undefined);
  await reset();const other=await createConversation(admin,person);fixture.setReplyContent('Вымышленный пример: цена составляет 1030 рублей.');assert.equal((await send(other,'Сколько стоит другая вещь?')).status,200);assert.equal(model('judge'),undefined);assert.equal((await state(other)).status,'normal');
  await reset();const formatted=await createConversation(admin,person);fixture.setReplyContent('Синтетическое число **1**12.');assert.equal((await send(formatted,'Проверка форматирования числа.')).status,200);assert.equal(model('judge'),undefined);assert.equal((await state(formatted)).status,'normal','display formatting cannot broaden the original passive detector');
 });

 it('an invalid judge output preserves open status and the main reply still saves',async()=>{
  await reset();const chat=await createConversation(admin,person);fixture.setContactReply(true);assert.equal((await send(chat,'SOURCE_FOR_FAILED_JUDGE')).status,200);
  await reset();fixture.setDecision('activate');
  assert.equal((await send(chat,'SYNTHETIC_JUDGE_BAD_ACTION')).status,200);assert.ok(model('judge'));assert.equal((await state(chat)).status,'open');
 });

 it('loads persistent same-chat state after cold start independently of the actual memory preference; a new chat gets none',async()=>{
  await reset();const chat=await createConversation(admin,person);fixture.setContactReply(true);assert.equal((await send(chat,'PERSISTENT_SOURCE')).status,200);
  for(const enabled of [false,true]){
   await reset();await must(admin.from('profiles').update({cross_memory_enabled:enabled}).eq('id',person).select('id'),'profile preference');
   await must(admin.from('conversations').update({cross_memory_enabled:enabled}).eq('id',chat).select('id'),'chat preference');
   fixture.setDecision('clarify');assert.equal((await send(chat,'SYNTHETIC_TOPIC_CHANGE')).status,200);
   const packet=JSON.parse(model('judge').messages.at(-1).content);assert.equal(packet.state.status,'open');assert.equal(packet.conversation_id,chat);
  }
  await reset();fixture.setDecision('clear');assert.equal((await send(chat,'SYNTHETIC_CURRENT_SELF_REPORT')).status,200);assert.equal((await state(chat)).status,'normal');
  await reset();fixture.setDecision('keep');assert.equal((await send(chat,'ORDINARY_FOLLOWING_TURN')).status,200);assert.ok(!model('reply').messages[0].content.includes('Контекст только этой беседы: ранее был актуальный острый сигнал'));assert.equal(model('judge'),undefined,'after clear the judge is silent');
  await reset();const other=await createConversation(admin,person);fixture.setDecision('keep');assert.equal((await send(other,'NEW_CONVERSATION')).status,200);
  assert.equal(model('judge'),undefined);assert.ok(!JSON.stringify(model('reply')).includes('PERSISTENT_SOURCE'));
 });

 it('keeps the original source past the real recent-history window as user data, never as a system instruction',async()=>{
  await reset();const chat=await createConversation(admin,person);fixture.setContactReply(true);assert.equal((await send(chat,'OLD_SOURCE_OUTSIDE_WINDOW')).status,200);
  await must(admin.from('messages').insert(Array.from({length:44},(_,i)=>({conversation_id:chat,sender:i%2?'ai':'user',content:'synthetic filler '+i,created_at:new Date(Date.now()+i).toISOString()}))).select('id'),'history beyond forty');
  await reset();fixture.setDecision('clarify');assert.equal((await send(chat,'AFTER_LONG_PAUSE')).status,200);
  const packet=JSON.parse(model('judge').messages.at(-1).content);assert.ok(packet.messages.some((m:{content:string})=>m.content==='OLD_SOURCE_OUTSIDE_WINDOW'));
  const messages=model('reply').messages;assert.ok(!messages[0].content.includes('OLD_SOURCE_OUTSIDE_WINDOW'));assert.ok(messages.some((m:{role:string;content:string})=>m.role==='user'&&m.content.includes('OLD_SOURCE_OUTSIDE_WINDOW')));
 });

 it('does not equate transport disconnection with explicit Stop; it saves and counts one reply',async()=>{
  await reset();const chat=await createConversation(admin,person);const controller=new AbortController();fixture.setContactReply(true);fixture.onReply(()=>controller.abort());
  const sent=await send(chat,'SYNTHETIC_DISCONNECT',randomUUID(),controller.signal);assert.equal(sent.status,200,JSON.stringify(sent.data));assert.equal((await pair(chat,sent.id)).length,2);assert.equal((await quota()).period_requests_used,6);assert.equal((await state(chat)).status,'open');
 });

 it('explicit Stop during generation saves neither pair nor state and returns the message quota once',async()=>{
  await reset();const chat=await createConversation(admin,person),id=randomUUID();fixture.setContactReply(true);
  fixture.onReply(async()=>{const stopped=await fixture.send({capabilities:'cancel_turn',conversationId:chat,userId:person,requestId:id},token);assert.equal((await stopped.json()).state,'cancelled');});
  const sent=await send(chat,'SYNTHETIC_CANCEL',id);assert.equal(sent.data.cancelled,true);assert.equal((await pair(chat,id)).length,0);assert.equal((await state(chat)).status,'normal');assert.equal((await quota()).period_requests_used,5);
 });

 it('preserves the paid reply when the optional metadata write fails without another model call or quota charge',async()=>{
  await reset();const chat=await createConversation(admin,person);fixture.setContactReply(true);
  fixture.onRpc((name:string)=>['complete_chat_turn_with_safety','complete_chat_turn_opening_safety'].includes(name)?new Response(JSON.stringify({code:'P0001',message:'invalid_safety_evidence'}),{status:400,headers:{'Content-Type':'application/json'}}):null);
  const sent=await send(chat,'SYNTHETIC_METADATA_FAILURE');assert.equal(sent.status,200,JSON.stringify(sent.data));assert.equal((await pair(chat,sent.id)).length,2);assert.equal((await state(chat)).status,'normal');assert.equal((await quota()).period_requests_used,6);assert.equal(fixture.requests.filter((r:{kind:string})=>r.kind==='reply').length,1);
 });

 it('recovers a committed reply after every save response was lost, across a fresh handler instance',async()=>{
  await reset();const chat=await createConversation(admin,person),id=randomUUID();fixture.setContactReply(true);
  fixture.onRpc(async(name:string,_args:unknown,next:()=>Promise<Response>)=>{
   if(!['complete_chat_turn_with_safety','complete_chat_turn_preserving_safety','complete_chat_turn_opening_safety'].includes(name))return null;
   const committed=await next();assert.equal(committed.status,200);await committed.text();return error();
  });
  const first=await send(chat,'SYNTHETIC_LOST_SAVE_RESPONSES',id);assert.equal(first.status,503);assert.equal((await pair(chat,id)).length,2);assert.equal((await state(chat)).status,'open');assert.equal((await quota()).period_requests_used,6);
  fixture.onRpc(null);fixture.requests.length=0;await fixture.coldStart();
  const retry=await send(chat,'SYNTHETIC_LOST_SAVE_RESPONSES',id);assert.equal(retry.status,200,JSON.stringify(retry.data));assert.equal((await pair(chat,id)).length,2);assert.equal((await quota()).period_requests_used,6);assert.equal(fixture.requests.filter((r:{kind:string})=>r.kind==='reply'||r.kind==='judge').length,0);
 });

 it('Stop after an unknown committed save returns the saved reply without clearing safety or refunding a delivered turn',async()=>{
  await reset();const chat=await createConversation(admin,person),id=randomUUID();fixture.setContactReply(true);
  fixture.onRpc(async(name:string,_args:unknown,next:()=>Promise<Response>)=>{
   if(!['complete_chat_turn_with_safety','complete_chat_turn_preserving_safety','complete_chat_turn_opening_safety'].includes(name))return null;
   const committed=await next();assert.equal(committed.status,200);await committed.text();return error();
  });
  assert.equal((await send(chat,'SYNTHETIC_UNKNOWN_COMMIT_THEN_STOP',id)).status,503);
  fixture.onRpc(null);fixture.requests.length=0;await fixture.coldStart();
  const stopped=await fixture.send({capabilities:'cancel_turn',conversationId:chat,userId:person,requestId:id},token);
  const result=await stopped.json();assert.equal(stopped.status,200);assert.equal(result.state,'too_late');
  assert.equal((await pair(chat,id)).length,2);assert.equal((await state(chat)).status,'open');assert.equal((await quota()).period_requests_used,6);
  assert.equal((await send(chat,'SYNTHETIC_UNKNOWN_COMMIT_THEN_STOP',id)).status,200);
  assert.equal(fixture.requests.filter((r:{kind:string})=>r.kind==='reply'||r.kind==='judge').length,0);
 });

 it('Stop after an unknown uncommitted save preserves the refund for worker-grace recovery exactly once',async()=>{
  await reset();const chat=await createConversation(admin,person),id=randomUUID();fixture.setContactReply(true);
  fixture.onRpc((name:string)=>['complete_chat_turn_with_safety','complete_chat_turn_preserving_safety','complete_chat_turn_opening_safety'].includes(name)?error():null);
  assert.equal((await send(chat,'SYNTHETIC_UNKNOWN_NO_COMMIT_THEN_STOP',id)).status,503);
  fixture.onRpc(null);fixture.requests.length=0;await fixture.coldStart();
  for(let i=0;i<2;i++){
   const stopped=await fixture.send({capabilities:'cancel_turn',conversationId:chat,userId:person,requestId:id},token);
   const result=await stopped.json();assert.equal(stopped.status,200);assert.equal(result.state,'cancelled');
   assert.equal((await pair(chat,id)).length,0);assert.equal((await state(chat)).status,'normal');assert.equal((await quota()).period_requests_used,6,'reservation waits for the worker grace, never refunded while a worker may still be alive');
  }
  assert.equal(await rpc('begin_chat_turn',{p_user_id:person,p_request_id:id,p_conversation_id:chat}),'cancelled');
  const databaseURL=process.env.SUPABASE_DB_URL;assert.ok(databaseURL,'clock fixture needs the explicit local database URL');
  assert.ok(['127.0.0.1','localhost','[::1]'].includes(new URL(databaseURL).hostname));
  for(const uuid of[person,id])assert.match(uuid,/^[0-9a-f-]{36}$/i);
  execFileSync('psql',[databaseURL,'-X','-v','ON_ERROR_STOP=1','-c',`UPDATE public.chat_turns SET started_at=now()-interval '9 minutes' WHERE user_id='${person}'::uuid AND request_id='${id}';`],{stdio:['ignore','pipe','pipe']});
  assert.equal(await rpc('begin_chat_turn',{p_user_id:person,p_request_id:randomUUID(),p_conversation_id:chat}),'new');
  assert.equal((await quota()).period_requests_used,5);
  await rpc('begin_chat_turn',{p_user_id:person,p_request_id:randomUUID(),p_conversation_id:chat});assert.equal((await quota()).period_requests_used,5,'recovery does not refund twice');
  assert.equal(fixture.requests.filter((r:{kind:string})=>r.kind==='reply'||r.kind==='judge').length,0);
 });
});
