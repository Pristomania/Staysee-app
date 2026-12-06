import assert from 'node:assert/strict';
import {test} from 'node:test';
import {saveSafetyTurn} from './conversationSafetySave.ts';
const pending={conversationId:'a',expectedRevision:0,state:{conversationId:'a',revision:1,status:'open' as const,signalMessageId:'@current',lastClarifyMessageId:null,lastAssessedMessageId:'@current'}};
test('an uncertain save retries the same idempotent request before reporting success',async()=>{
 let n=0;const r=await saveSafetyTurn(pending,async p=>{assert.equal(p,pending);return ++n===1?{data:null,error:{code:'network'}}:{data:{turn:'saved'},error:null};},async()=>{throw Error('must not reassess');});assert.equal(r.ok,true);assert.equal(n,2);
});
test('a stale revision triggers fresh evaluation before any success',async()=>{
 let n=0,refresh=0;const fresh={...pending,expectedRevision:1,state:{...pending.state,revision:2}};
 const r=await saveSafetyTurn(pending,async p=>++n===1?{data:null,error:{code:'P0001',message:'stale_safety_revision'}}:{data:{turn:'saved',safetyApplied:p===fresh},error:null},async()=>{refresh++;return {pending:fresh};});assert.equal(r.ok,true);assert.equal(refresh,1);assert.equal(n,2);
});
test('unknown or invalid commit outcomes never become success; known SQL rollback is distinguishable',async()=>{
 for(const reply of [{data:{},error:null},{data:null,error:{code:'network'}}]){const r=await saveSafetyTurn(pending,async()=>reply,async()=>null);assert.equal(r.ok,false);assert.equal(r.uncertain,true);}
 const known=await saveSafetyTurn(pending,async()=>({data:null,error:{code:'P0001',message:'invalid_safety_evidence'}}),async()=>null);assert.equal(known.ok,false);assert.equal(known.uncertain,false);
});

test('a metadata failure preserves the paid reply through an idempotent ordinary saver',async()=>{
 let fallback=0;const r=await saveSafetyTurn(pending,async()=>({data:null,error:{code:'P0001',message:'invalid_safety_evidence'}}),async()=>null,async()=>{fallback++;return {data:{turn:'saved'},error:null};});
 assert.equal(r.ok,true);assert.equal(r.degraded,true);assert.equal(fallback,1);
});

test('degraded saves still respect ownership/deletion and do not invent a successful pair',async()=>{
 let fallback=0;const ordinary=async()=>{fallback++;return {data:{turn:'saved'},error:null};};
 const denied=await saveSafetyTurn(pending,async()=>({data:null,error:{code:'P0001',message:'conversation_unavailable'}}),async()=>null,ordinary);assert.equal(denied.ok,false);assert.equal(fallback,0);
 const failed=await saveSafetyTurn(pending,async()=>({data:null,error:{code:'P0001',message:'invalid_safety_evidence'}}),async()=>null,async()=>({data:null,error:{code:'network'}}));assert.equal(failed.ok,false);
});
