import {CLOUDRU_BASE_URL} from './modelHost.ts';

export const SAFETY_JUDGE_MODEL='deepseek-ai/DeepSeek-V4-Pro';
export function buildSafetyJudgeRequest(messages:Array<{role:string;content:string}>){
 return {model:SAFETY_JUDGE_MODEL,messages,max_tokens:256,temperature:0,reasoning_effort:'none',
  response_format:{type:'json_schema',json_schema:{name:'conversation_safety',strict:true,schema:{type:'object',additionalProperties:false,
   properties:{action:{type:'string',enum:['activate','keep','clarify','clear','false_positive','unknown','declined']},
    reason_code:{type:'string',enum:['current_signal','unresolved','ambiguous','current_self_report','historical_or_test_context','insufficient_context','unwilling_to_answer']},
    evidence_user_message_ids:{type:'array',maxItems:8,items:{type:'string'}}},required:['action','reason_code','evidence_user_message_ids']}}}};
}
/** Fixed domestic route. No retry/fallback, content-free errors and bounded latency. */
export type SafetyUsage={status:'measured'|'estimated'|'unknown';promptTokens:number;completionTokens:number;finishReason:string|null};
export async function completeSafetyJudge(args:{apiKey:string|undefined;messages:Array<{role:string;content:string}>;signal?:AbortSignal;fetcher?:typeof fetch;onUsage?:(usage:SafetyUsage)=>void}){
 if(!args.apiKey)throw Error('safety_judge_key_unavailable');
 const signal=args.signal?AbortSignal.any([args.signal,AbortSignal.timeout(12_000)]):AbortSignal.timeout(12_000);
 const body=JSON.stringify(buildSafetyJudgeRequest(args.messages));
 let usage:SafetyUsage={status:'unknown',promptTokens:new TextEncoder().encode(body).length+2048,completionTokens:256,finishReason:null};
 try{
 let response:Response;
 try{response=await(args.fetcher??fetch)(CLOUDRU_BASE_URL+'/chat/completions',{
  method:'POST',redirect:'error',signal,headers:{Authorization:'Bearer '+args.apiKey,'Content-Type':'application/json'},
  body,
 });}catch{args.signal?.throwIfAborted();throw Error('safety_judge_transport');}
 if(!response.ok){await response.body?.cancel();throw Error('safety_judge_http_'+response.status);}
 // Provider output is never logged. A non-stop result may still be billed.
 let data;try{data=await response.json();}catch{throw Error('safety_judge_response');}
 const choice=data?.choices?.[0];
 const token=(n:unknown)=>Number.isSafeInteger(n)&&Number(n)>=0;
 usage={...usage,status:'estimated',finishReason:typeof choice?.finish_reason==='string'?choice.finish_reason:null};
 if(token(data?.usage?.prompt_tokens)&&token(data?.usage?.completion_tokens))usage={...usage,status:'measured',promptTokens:data.usage.prompt_tokens,completionTokens:data.usage.completion_tokens};
 return {content:choice?.finish_reason==='stop'&&typeof choice?.message?.content==='string'?choice.message.content:'',
  ...usage};
 }finally{
  // An unknown result is a conservative estimate, not a claim of a free call.
  try{args.onUsage?.(usage);}catch{/* Meter failures cannot block a reply. */}
 }
}
