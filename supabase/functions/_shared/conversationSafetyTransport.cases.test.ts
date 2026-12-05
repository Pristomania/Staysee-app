import assert from 'node:assert/strict';
import {test} from 'node:test';
import {completeSafetyJudge} from './conversationSafetyTransport.ts';

test('judge uses only the measured Cloud.ru model/parameters and returns usage separately',async()=>{
 let request:RequestInit|undefined;
 const r=await completeSafetyJudge({apiKey:'synthetic-secret',messages:[{role:'user',content:'synthetic'}],fetcher:async(url,init)=>{
  assert.equal(url,'https://foundation-models.api.cloud.ru/v1/chat/completions');request=init;
  return new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{content:'{}'}}],usage:{prompt_tokens:100,completion_tokens:10}}));
 }});
 const body=JSON.parse(String(request?.body));assert.equal(body.model,'deepseek-ai/DeepSeek-V4-Pro');assert.equal(body.temperature,0);assert.equal(body.response_format.type,'json_schema');assert.equal(body.response_format.json_schema.strict,true);assert.equal(body.reasoning_effort,'none');assert.equal(body.max_tokens,256);assert.equal(request?.redirect,'error');assert.equal(r.content,'{}');assert.equal(r.promptTokens,100);
});

test('no retry or fallback; errors never contain provider body or secret',async()=>{
 let calls=0;await assert.rejects(completeSafetyJudge({apiKey:'synthetic-secret',messages:[],fetcher:async()=>{calls++;return new Response('synthetic-secret private body',{status:500});}}),e=>String(e)==='Error: safety_judge_http_500');assert.equal(calls,1);
 await assert.rejects(completeSafetyJudge({apiKey:'',messages:[],fetcher:async()=>{throw Error('must not fetch');}}),/key_unavailable/);
});

test('truncated and missing outputs cannot become decisions, billed usage still returned',async()=>{
 const r=await completeSafetyJudge({apiKey:'synthetic',messages:[],fetcher:async()=>new Response(JSON.stringify({choices:[{finish_reason:'length',message:{content:'{}'}}],usage:{prompt_tokens:20,completion_tokens:256}}))});assert.equal(r.content,'');assert.equal(r.completionTokens,256);
});

test('missing usage and failed dispatched calls are accounted as estimates or unknown, never free',async()=>{
 const records:Array<{status:string;promptTokens:number;completionTokens:number}>=[];
 const onUsage=(r:{status:string;promptTokens:number;completionTokens:number})=>{records.push(r);};
 await completeSafetyJudge({apiKey:'synthetic',messages:[{role:'user',content:'synthetic'}],onUsage,fetcher:async()=>new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{content:'{}'}}]}))});
 await assert.rejects(completeSafetyJudge({apiKey:'synthetic',messages:[],onUsage,fetcher:async()=>{throw Error('private provider text');}}));
 assert.deepEqual(records.map(r=>r.status),['estimated','unknown']);assert.ok(records.every(r=>r.promptTokens>0&&r.completionTokens===256));
});
