import assert from 'node:assert/strict';
import {test} from 'node:test';
import {evaluateConversationSafety,buildConversationSafetyMessages,buildSafetyContinuationPrompt} from './conversationSafetyJudge.ts';
import type {SafetyInput} from './conversationSafetyContract.ts';
const state={conversationId:'a',revision:1,status:'open' as const,signalMessageId:'u1',lastClarifyMessageId:null,lastAssessedMessageId:'u1'};
const input:SafetyInput={conversationId:'a',revision:1,currentUserMessageId:'u2',state,messages:[{id:'u1',role:'user',content:'synthetic initial signal'},{id:'u2',role:'user',content:'synthetic present self-report'}]};
test('pure judge request separates instructions from untrusted conversation data',()=>{
 const messages=buildConversationSafetyMessages(input);assert.equal(messages[0].role,'system');assert.equal(messages[1].role,'user');
 const body=JSON.parse(messages[1].content);assert.equal(body.conversation_id,'a');assert.equal(body.messages.length,2);
 assert.ok(!messages[0].content.includes(input.messages[0].content));
});
test('normal-state input cannot dispatch the judge or offer primary activation',async()=>{
 const normal={...input,state:{...state,status:'normal' as const,signalMessageId:null}};
 const data=JSON.parse(buildConversationSafetyMessages(normal)[1].content);assert.ok(!data.allowed_actions.includes('activate'));
 assert.equal(await evaluateConversationSafety(normal,async()=>{throw Error('must not dispatch');}),null);
});
test('the prompt shows a valid JSON example with separate action and reason fields',()=>{
 const system=buildConversationSafetyMessages(input)[0].content;
 const example=system.match(/Пример JSON: (\{[^\n]+\})/)?.[1];assert.ok(example,'missing unambiguous schema example');
 const parsed=JSON.parse(example.replace('CURRENT_USER_ID','u2'));assert.equal(parsed.action,'clarify');assert.equal(parsed.reason_code,'ambiguous');
});
test('judge validates output and degrades to unknown without swallowing request cancellation',async()=>{
 assert.equal((await evaluateConversationSafety(input,async()=>'{"action":"clear","reason_code":"current_self_report","evidence_user_message_ids":["u2"]}'))?.action,'clear');
 assert.equal(await evaluateConversationSafety(input,async()=>'{bad'),null);
 assert.equal(await evaluateConversationSafety(input,async()=>{throw Error('timeout');}),null);
 const abort=new AbortController();abort.abort();await assert.rejects(evaluateConversationSafety(input,async()=>'',abort.signal),/abort/i);
});
test('continuation context never claims a diagnosis; prevents repetition and disappears for normal state',()=>{
 assert.ok(buildSafetyContinuationPrompt(state,false).includes('не повторяй'));
 assert.ok(buildSafetyContinuationPrompt(state,true).includes('один'));
 assert.equal(buildSafetyContinuationPrompt({...state,status:'normal'},false),'');
});
