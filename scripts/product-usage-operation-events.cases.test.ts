import assert from 'node:assert/strict';
import test from 'node:test';
import { parseUsageEvent } from '../supabase/functions/_shared/productUsageCatalog';
import { createUsageOperation } from '../src/lib/productUsage/operations';
import { createVoiceDictationController } from '../src/lib/voiceDictationController';
import { createSpeechPlayer } from '../src/lib/voice/speechPlayer';
import {readFileSync} from 'node:fs';
import ts from 'typescript';

test('copy and voice have permitted outcomes, but clients cannot supply quantities or tariff', () => {
  assert.deepEqual(parseUsageEvent({screen:'chat',action:'chat.copy',outcome:'success'}), {screen:'chat',action:'chat.copy',outcome:'success'});
  assert.ok(parseUsageEvent({screen:'chat',action:'voice.listen.operation',outcome:'cancelled'}));
  for (const extra of [{seconds:50},{tier:'premium'},{text:'private'},{messageId:'private'}])
    assert.equal(parseUsageEvent({screen:'chat',action:'chat.copy',outcome:'success',...extra}), null);
  assert.equal(parseUsageEvent({screen:'chat',action:'chat.send.click',outcome:'success'}), null);
  assert.equal(parseUsageEvent({screen:'conversation-guide',action:'guide.copy',outcome:'blocked'}),null);
  assert.ok(parseUsageEvent({screen:'chat',action:'chat.send.attempt',outcome:'error'}));
});

test('one operation emits a start and only its first terminal outcome', () => {
  const events: unknown[] = [];
  const end = createUsageOperation('voice.listen.operation', e=>events.push(e));
  end('cancelled'); end('success'); end('error');
  assert.deepEqual(events, [{screen:'chat',action:'voice.listen.operation',outcome:'click'},
    {screen:'chat',action:'voice.listen.operation',outcome:'cancelled'}]);
});

test('an unavailable telemetry sink cannot break the operation', () => {
  assert.doesNotThrow(() => createUsageOperation('chat.copy',()=>{throw Error('offline');})('success'));
});

test('dictation duplicate start and late end after cancellation have one measured outcome', async () => {
  const events: unknown[] = [];
  let end = () => {};
  const options = {adapter:{supported:true, start: async (cb: {onEnd():void}) => {
    end = cb.onEnd; return {stop(){},dispose(){}};
  }}, beginOperation: () => createUsageOperation('voice.dictation.operation',e=>events.push(e))};
  const controller = createVoiceDictationController(options);
  await controller.start(''); await controller.start('');
  controller.cancel(); end(); controller.dispose();
  assert.deepEqual(events, [{screen:'chat',action:'voice.dictation.operation',outcome:'click'},
    {screen:'chat',action:'voice.dictation.operation',outcome:'cancelled'}]);
});

test('failed audio context is a measured listening failure without reading message identity', () => {
  const events: unknown[] = [];
  const deps = {speak:async()=>new Response(),createContext:()=>{throw Error('disabled');},
    beginOperation:()=>createUsageOperation('voice.listen.operation',e=>events.push(e))};
  createSpeechPlayer(deps).toggle('private-message');
  assert.deepEqual(events, [{screen:'chat',action:'voice.listen.operation',outcome:'click'},
    {screen:'chat',action:'voice.listen.operation',outcome:'error'}]);
});
test('copy object types and invitation outcomes pass the strict pipeline without copied contents',()=>{
 for(const [screen,action]of [['chat','chat.copy.user'],['chat','chat.copy.assistant'],['tariffs','referral.copy.link'],['tariffs','referral.copy.invitation'],['tariffs','referral.share']]){
  for(const outcome of ['click','success','error','cancelled'])assert.ok(parseUsageEvent({screen,action,outcome}),`${action}:${outcome}`);
 }
});
test('a listening quota refusal is blocked, not a technical failure',async()=>{
 const events:unknown[]=[];
 const deps={speak:async()=>{throw Object.assign(Error('quota'),{code:'minutes_used'});},
  createContext:()=>({currentTime:0,destination:{},createBuffer:()=>({copyToChannel(){}}),createBufferSource:()=>{throw Error('not reached');},resume:async()=>{},close:async()=>{}}),
  beginOperation:()=>createUsageOperation('voice.listen.operation',e=>events.push(e))};
 createSpeechPlayer(deps).toggle('private'); await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(events,[{screen:'chat',action:'voice.listen.operation',outcome:'click'},{screen:'chat',action:'voice.listen.operation',outcome:'blocked'}]);
});
test('the real send failure handler records a client outcome and still restores the draft',()=>{
 const source=readFileSync('src/components/screens/ChatScreen.tsx','utf8');
 const sf=ts.createSourceFile('chat.tsx',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
 let expression='';const visit=(n:ts.Node)=>{if(ts.isVariableDeclaration(n)&&n.name.getText(sf)==='failSend')expression=n.initializer!.getText(sf);ts.forEachChild(n,visit);};visit(sf);
 assert.ok(expression);
 const events:unknown[]=[];
 const state:{error:string|null;messages:{id:string}[];draft:string}={error:null,messages:[{id:'pending'},{id:'saved'}],draft:''};
 const context={epoch:1,generationEpochRef:{current:1},finishUsage:createUsageOperation('chat.send.attempt',e=>events.push(e)),
  setLastFreeSent:()=>{},setSendError:(text:string)=>{state.error=text;},patchMessages:(f:(m:{id:string}[])=>{id:string}[])=>{state.messages=f(state.messages);},
  tempId:'pending',content:'synthetic_private_message',restoreDraftToInput:(text:string)=>{state.draft=text;},markInputKind:()=>{},sentKind:'typed',setAttachedImages:()=>{},sentImages:[]};
 const js=ts.transpileModule(`const handler=${expression};`,{compilerOptions:{target:ts.ScriptTarget.ES2020}}).outputText;
 const handler=new Function(...Object.keys(context),js+';return handler;')(...Object.values(context));
 handler('Limit reached','blocked');
 assert.deepEqual(events,[{screen:'chat',action:'chat.send.attempt',outcome:'click'},{screen:'chat',action:'chat.send.attempt',outcome:'blocked'}]);
 assert.equal(state.draft,'synthetic_private_message');assert.deepEqual(state.messages,[{id:'saved'}]);assert.equal(state.error,'Limit reached');
 assert.ok(!JSON.stringify(events).includes('synthetic_private_message'));
});
