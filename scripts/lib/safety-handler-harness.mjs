// Test-only adapter for the actual Deno chat entry. No remote model/mail traffic.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {build} from 'esbuild';
import {mkdir} from 'node:fs/promises';
import {readFileSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';

export async function safetyHandlerHarness({url,anonKey,serviceKey}){
 const parsed=new URL(url);assert.ok(['localhost','127.0.0.1','[::1]'].includes(parsed.hostname),'local test Supabase only');
 const nativeFetch=globalThis.fetch;const oldDeno=globalThis.Deno,oldEdge=globalThis.EdgeRuntime;
 const oldMail=globalThis.__safetyTestBlockedMail;
 const tasks=[],requests=[],forbidden=[];let handler,instance=0,decision='keep';
 const ordinaryReply='Это вымышленный ответ для проверки обработки запросов. Мы проверяем только передачу сообщений и сохранение данных в отдельной тестовой базе. Этот текст не является результатом работы настоящей модели и не используется как пример содержательной помощи.';
 let replyContent=ordinaryReply;
 let judgeHook=null,replyHook=null,rpcHook=null,databaseHook=null,contextBuilder;
 const env={SUPABASE_URL:url,SUPABASE_ANON_KEY:anonKey,SUPABASE_SERVICE_ROLE_KEY:serviceKey,
  CLOUDRU_API_KEY:'synthetic-provider-key-never-sent',STAYSEE_CHAT_MODEL:'deepseek-ai/DeepSeek-V4-Pro',
  STAYSEE_PROMPT_CORE:'v2',STAYSEE_PROMPT_CORE_DOC:'k3',STAYSEE_CONVERSATION_SAFETY_MODE:'preflight',
  STAYSEE_LEGACY_SUMMARY_OFF:'all',STAYSEE_LONG_MESSAGE_COMPACTION:'off',STAYSEE_RECALL_GATE_MODE:'off',
  STAYSEE_MEMORY_V3_MODE:'off',STAYSEE_MEMORY_V3_DIALOGUE_MODE:'off',STAYSEE_MEMORY_V3_LIFECYCLE_READ_MODE:'off',
  STAYSEE_STRUCTURED_TURN:'off',STAYSEE_PROTOCOL_SIGNALS:'0'};
 const completion=(body,content)=>new Response(JSON.stringify({id:'synthetic-response',model:body.model,
  choices:[{index:0,message:{role:'assistant',content},finish_reason:'stop'}],
  usage:{prompt_tokens:1000,completion_tokens:150,total_tokens:1150}}),{headers:{'Content-Type':'application/json'}});
 const reasons={keep:'unresolved',activate:'current_signal',clarify:'ambiguous',clear:'current_self_report',declined:'unwilling_to_answer',unknown:'insufficient_context',false_positive:'historical_or_test_context'};
 globalThis.Deno={env:{get:key=>env[key]},serve:callback=>{handler=callback;},memoryUsage:()=>process.memoryUsage()};
 globalThis.EdgeRuntime={waitUntil:promise=>tasks.push(Promise.resolve(promise))};
 globalThis.__safetyTestBlockedMail=()=>{forbidden.push('mail');throw Error('test blocks all mail');};
 globalThis.fetch=async(input,init)=>{
  const request=new Request(input,init);const target=new URL(request.url);
  const body=request.method==='POST'?await request.clone().json().catch(()=>null):null;
  if(target.origin===parsed.origin){
   if(databaseHook){const intercepted=await databaseHook(request);if(intercepted)return intercepted;}
   const rpc=target.pathname.startsWith('/rest/v1/rpc/')?target.pathname.split('/').at(-1):null;
   if(rpc)requests.push({kind:'rpc',name:rpc,body});
   const next=()=>nativeFetch(request);
   if(rpc&&rpcHook){const intercepted=await rpcHook(rpc,body,next);if(intercepted)return intercepted;}
   return next();
  }
  if(target.origin==='https://foundation-models.api.cloud.ru'){
   assert.equal(request.headers.get('Authorization'),'Bearer synthetic-provider-key-never-sent');
   if(target.pathname.endsWith('/embeddings')){
    requests.push({kind:'embedding',body});const items=Array.isArray(body.input)?body.input:[body.input];
    return new Response(JSON.stringify({model:body.model,data:items.map((_,index)=>({index,embedding:[1,...Array(1023).fill(0)]})),usage:{prompt_tokens:10,total_tokens:10}}),{headers:{'Content-Type':'application/json'}});
   }
   if(target.pathname.endsWith('/chat/completions')){
    const judge=body.response_format?.json_schema?.name==='conversation_safety';
    requests.push({kind:judge?'judge':'reply',body});
    if(judge){
     if(judgeHook)await judgeHook(body);
     const packet=JSON.parse(body.messages.at(-1).content);
     return completion(body,JSON.stringify({action:decision,reason_code:reasons[decision],evidence_user_message_ids:['keep','unknown'].includes(decision)?[]:[packet.current_user_message_id]}));
    }
    if(replyHook)await replyHook(body);
    return completion(body,replyContent);
   }
  }
  forbidden.push(target.origin+target.pathname);throw Error('test blocks external network');
 };
 const directory=resolve('.superpowers/sdd/2026-12-05-conversation-safety-judge-discussion');await mkdir(directory,{recursive:true});
 const outfile=resolve(directory,'chat-handler-fixture-'+process.pid+'-'+randomUUID()+'.mjs');
 try{
  await build({entryPoints:['supabase/functions/staysee-chat/index.ts'],bundle:true,format:'esm',platform:'node',outfile,
   plugins:[{name:'edge-runtime-test-boundaries',setup(b){
    b.onLoad({filter:/[\\/]staysee-chat[\\/]index\.ts$/},args=>({contents:readFileSync(args.path,'utf8')+'\nexport {buildContextPacket};',loader:'ts',resolveDir:dirname(args.path)}));
    b.onResolve({filter:/^jsr:/},args=>({path:args.path,namespace:'empty-types'}));
    b.onLoad({filter:/.*/,namespace:'empty-types'},()=>({contents:'',loader:'js'}));
    b.onResolve({filter:/^npm:@supabase\/supabase-js@/},()=>({path:'@supabase/supabase-js',external:true}));
    b.onResolve({filter:/postboxMail\.ts$/},()=>({path:'blocked-mail',namespace:'blocked-mail'}));
    b.onLoad({filter:/.*/,namespace:'blocked-mail'},()=>({contents:'export async function sendPostboxMail(){globalThis.__safetyTestBlockedMail();}',loader:'js'}));
   }}]});
 }catch(error){globalThis.fetch=nativeFetch;globalThis.Deno=oldDeno;globalThis.EdgeRuntime=oldEdge;globalThis.__safetyTestBlockedMail=oldMail;throw error;}
 return {
  env,requests,forbidden,
  setContactReply:enabled=>{replyContent=ordinaryReply+(enabled?' При непосредственной опасности позвони 112.':'');},
  setReplyContent:content=>{replyContent=content;},
  setDecision:value=>{assert.ok(value in reasons);decision=value;},
  onJudge:hook=>{judgeHook=hook;},onReply:hook=>{replyHook=hook;},onRpc:hook=>{rpcHook=hook;},
  onDatabase:hook=>{databaseHook=hook;},
  async coldStart(){const loaded=await import(pathToFileURL(outfile).href+'?instance='+instance++);contextBuilder=loaded.buildContextPacket;assert.equal(typeof handler,'function');},
  context:input=>contextBuilder(input),
  async send(body,token,{signal}={}){
   assert.equal(typeof handler,'function');return handler(new Request('http://localhost/functions/v1/staysee-chat',{
    method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body),signal,
   }));
  },
  async drain(){while(tasks.length)await Promise.allSettled(tasks.splice(0));},
  async close(){while(tasks.length)await Promise.allSettled(tasks.splice(0));globalThis.fetch=nativeFetch;globalThis.Deno=oldDeno;globalThis.EdgeRuntime=oldEdge;globalThis.__safetyTestBlockedMail=oldMail;},
 };
}
