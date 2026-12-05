import assert from 'node:assert/strict';
import {test} from 'node:test';
import {prepareConversationSafety} from './conversationSafetyRuntime.ts';
const state={conversationId:'a',revision:1,status:'open',signalMessageId:'old',lastClarifyMessageId:'old',lastAssessedMessageId:'old'};
const snapshot={state,messages:[{id:'old',role:'user',content:'synthetic initial signal'}]};
const args={enabled:true,openHint:true,userId:'u',conversationId:'a',text:'synthetic present report'};
test('off mode makes no database or model calls',async()=>{
 const r=await prepareConversationSafety({...args,enabled:false},async()=>{throw Error('must not read');},async()=>{throw Error('must not call');});assert.equal(r,null);
});
test('snapshot scope is validated before model call',async()=>{
 let called=false;assert.equal(await prepareConversationSafety(args,async()=>({...snapshot,state:{...state,conversationId:'other'}}),async()=>{called=true;return '';}),null);assert.equal(called,false);
});

test('malformed snapshots fail safely without blocking the ordinary reply',async()=>{
 for(const bad of [{...snapshot,messages:[null]}, {...snapshot,messages:[{}]}, {...snapshot,state:{...state,status:'normal',signalMessageId:'old'}}]){
  assert.equal(await prepareConversationSafety(args,async()=>bad,async()=>{throw Error('must not call');}),null);
 }
});
test('a current self-report becomes a pending CAS transition, never a direct database write',async()=>{
 const r=await prepareConversationSafety(args,async()=>snapshot,async()=>'{"action":"clear","reason_code":"current_self_report","evidence_user_message_ids":["@current"]}');
 assert.equal(r?.pending?.state.status,'normal');assert.equal(r?.pending?.expectedRevision,1);assert.equal(r?.prompt,'');
});
test('failed judge preserves open context and does not repeat the clarification',async()=>{
 const r=await prepareConversationSafety(args,async()=>snapshot,async()=>{throw Error('timeout');});
 assert.equal(r?.pending,null);assert.ok(r?.prompt.includes('не повторяй'));assert.ok(!r?.prompt.includes('synthetic initial signal'));assert.ok(r?.sourceMessage?.content.includes('synthetic initial signal'));assert.equal(r?.sourceMessage?.role,'user');
});

test('model-written photo descriptions cannot become user self-report evidence',async()=>{
 let payload='';await prepareConversationSafety(args,async()=>({...snapshot,messages:[{id:'old',role:'user',content:'Мои слова\n\n[Фото 1: synthetic model description]'}]}),async messages=>{payload=messages[1].content;return '';});
 assert.ok(payload.includes('Мои слова'));assert.ok(!payload.includes('synthetic model description'));
});

test('the entire optional stage has a deadline, including an unresponsive database loader',{timeout:500},async()=>{
 // AbortSignal.timeout is unref'ed in Node. The deliberately handle-free mocks
 // need one live handle so Node22 cannot exit before either deadline is tested.
 const keepAlive=setInterval(()=>{},1000);
 try{
 const started=Date.now();assert.equal(await prepareConversationSafety({...args,timeoutMs:10},async()=>new Promise(()=>{}),async()=>''),null);assert.ok(Date.now()-started<500);
 const open=await prepareConversationSafety({...args,timeoutMs:10},async()=>snapshot,async()=>new Promise(()=>{}));assert.equal(open?.pending,null);assert.ok(open?.prompt.includes('не повторяй'));
 }finally{clearInterval(keepAlive);}
});
test('a normal conversation makes no optional database or model call',async()=>{
 assert.equal(await prepareConversationSafety({...args,openHint:false},async()=>{throw Error('must not read');},async()=>{throw Error('must not call');}),null);
});
test('a stale open hint with a normal snapshot cannot run primary assessment',async()=>{
 const normal={state:{...state,status:'normal',revision:0,signalMessageId:null,lastClarifyMessageId:null,lastAssessedMessageId:null},messages:[]};
 const r=await prepareConversationSafety(args,async()=>normal,async()=>'{"action":"activate","reason_code":"current_signal","evidence_user_message_ids":["@current"]}');
 assert.equal(r,null);
});
