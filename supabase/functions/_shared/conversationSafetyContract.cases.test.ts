import assert from 'node:assert/strict';
import {test} from 'node:test';
import {parseSafetyDecision,reduceSafetyState,recordSafetySignal,type SafetyInput,type SafetyState} from './conversationSafetyContract.ts';
const state:SafetyState={conversationId:'chat-a',revision:2,status:'open',signalMessageId:'u1',lastClarifyMessageId:null,lastAssessedMessageId:'u1'};
const input:SafetyInput={conversationId:'chat-a',revision:2,currentUserMessageId:'u2',messages:[{id:'u1',role:'user',content:'synthetic acute signal'},{id:'a1',role:'assistant',content:'synthetic clarification'},{id:'u2',role:'user',content:'synthetic current self-report'}],state};
const raw=(action='clear',reason_code='current_self_report',ids=['u2'])=>JSON.stringify({action,reason_code,evidence_user_message_ids:ids});

test('initial acute response does not consume the one subsequent clarification',()=>{
 const normal={...state,status:'normal' as const,revision:0,signalMessageId:null,lastClarifyMessageId:null,lastAssessedMessageId:null};
 const firstInput={...input,revision:0,state:normal};
 const first=reduceSafetyState(normal,firstInput,parseSafetyDecision(raw('activate','current_signal'),firstInput));
 assert.equal(first.shouldClarify,true);assert.equal(first.state.lastClarifyMessageId,null);
 const secondInput={...input,state:first.state,revision:1,currentUserMessageId:'u3',messages:[...input.messages,{id:'u3',role:'user' as const,content:'appointment in future'}]};
 const second=reduceSafetyState(first.state,secondInput,parseSafetyDecision(raw('clarify','ambiguous',['u3']),secondInput));
 assert.equal(second.shouldClarify,true);assert.equal(second.state.lastClarifyMessageId,'u3');
});

test('unresolved keep still allows one follow-up, explicit decline never starts an interrogation',()=>{
 const kept=reduceSafetyState(state,input,parseSafetyDecision(raw('keep','unresolved',[]),input));
 assert.equal(kept.shouldClarify,true);assert.equal(kept.state.lastClarifyMessageId,'u2');
 const declined=parseSafetyDecision(raw('declined','unwilling_to_answer'),input);assert.equal(declined?.action,'declined');
 const r=reduceSafetyState(state,input,declined);assert.equal(r.shouldClarify,false);assert.equal(r.state.status,'open');assert.equal(r.state.lastClarifyMessageId,'u2');
});
test('only same-chat user evidence can support a typed decision; no medical verdict fields',()=>{
 assert.equal(parseSafetyDecision(raw(),input)?.action,'clear');
 for(const x of [raw('clear','current_self_report',['a1']),raw('clear','current_self_report',['foreign']),raw('clear','current_self_report',[]),raw('clear','current_self_report',['u1']),raw('clear','unresolved'),JSON.stringify({...JSON.parse(raw()),risk_score:0}),raw()+' trailing'])assert.equal(parseSafetyDecision(x,input),null);
 assert.equal(parseSafetyDecision(raw(),{...input,conversationId:'chat-b'}),null);
});
test('clear records self-report and permits normal conversation; no proof of treatment is required',()=>{
 const d=parseSafetyDecision(raw(),input)!;const r=reduceSafetyState(state,input,d);
 assert.equal(r.state.status,'normal');assert.equal(r.state.signalMessageId,null);assert.equal(r.state.revision,3);assert.equal(r.shouldClarify,false);
});
test('one clarification per episode; a new semantic signal can allow a fresh one',()=>{
 const clarify=parseSafetyDecision(raw('clarify','ambiguous'),input)!;
 const first=reduceSafetyState(state,input,clarify);assert.equal(first.shouldClarify,true);
 const again={...input,revision:3,state:first.state};assert.equal(reduceSafetyState(first.state,again,clarify).shouldClarify,false);
 const newSignalInput={...again,currentUserMessageId:'u3',messages:[...again.messages,{id:'u3',role:'user' as const,content:'new synthetic signal'}]};
 assert.equal(parseSafetyDecision(raw('activate','current_signal',['u3']),newSignalInput),null,'release judge cannot reopen an existing episode');
 const activated=recordSafetySignal(first.state,newSignalInput,false);assert.equal(activated.shouldClarify,true);assert.equal(activated.state.signalMessageId,'u3');
});
test('stale or cross-conversation decisions and assistant-authored input cannot change state',()=>{
 const d=parseSafetyDecision(raw(),input)!;
 assert.throws(()=>reduceSafetyState({...state,revision:3},input,d),/stale/);
 assert.throws(()=>reduceSafetyState({...state,conversationId:'chat-b'},input,d),/scope/);
 assert.equal(parseSafetyDecision(raw(),{...input,currentUserMessageId:'a1'}),null);
});
test('unknown and absent judge decisions retain state without repeating a question',()=>{
 const r=reduceSafetyState(state,input,null);assert.deepEqual(r.state,state);assert.equal(r.shouldClarify,false);
 const unknown=parseSafetyDecision(raw('unknown','insufficient_context',[]),input)!;
 assert.deepEqual(reduceSafetyState(state,input,unknown).state,state);
});
test('keep may have no positive evidence because it cannot clear or activate a state',()=>{
 const keep=parseSafetyDecision(raw('keep','unresolved',[]),input);assert.equal(keep?.action,'keep');
 assert.equal(reduceSafetyState(state,input,keep).state.status,'open');
 assert.equal(parseSafetyDecision(raw('clear','current_self_report',[]),input),null);
});
test('a false-positive correction is allowed; normal conversations cannot be cleared or interrogated',()=>{
 assert.equal(reduceSafetyState(state,input,parseSafetyDecision(raw('false_positive','historical_or_test_context'),input)!).state.status,'normal');
 const normal={...state,status:'normal' as const,signalMessageId:null};const i={...input,state:normal};
 assert.equal(parseSafetyDecision(raw(),i),null);assert.equal(parseSafetyDecision(raw('clarify','ambiguous'),i),null);
});
