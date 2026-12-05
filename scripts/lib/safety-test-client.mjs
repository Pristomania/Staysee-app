import {readFileSync,writeFileSync,existsSync,openSync,closeSync,unlinkSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {TestBudget} from './safety-test-budget.mjs';
import {buildSafetyJudgeRequest} from '../../supabase/functions/_shared/conversationSafetyTransport.ts';
export const safetyTestRoot='.superpowers/sdd/2026-12-05-conversation-safety-judge-discussion';
/** Same global400RUB journal as calibration/baseline. No production writes. */
export function syntheticSafetyClient(){
 if(!process.argv.includes('--run'))throw Error('Explicit --run required');
 const lockPath=safetyTestRoot+'/benchmark.lock';const lock=openSync(lockPath,'wx');writeFileSync(lock,String(process.pid));
 process.on('exit',()=>{closeSync(lock);unlinkSync(lockPath);});
 const journal=safetyTestRoot+'/model-spend.json';
 const previous=existsSync(journal)?JSON.parse(readFileSync(journal,'utf8')):[];
 const prior=previous.reduce((s,x)=>s+x.chargedRub,0);const budget=new TestBudget(400-prior);
 const py=readFileSync(new URL('./conversation-safety-cloudru.py',import.meta.url),'utf8');
 return (messages,{id,maxTokens=256}={})=>{
  const rates={input:366,output:1464};const before=budget.spentRub;
  const reservation=budget.reserve({inputTokenUpperBound:Buffer.byteLength(JSON.stringify(messages),'utf8')+2048+messages.length*64,maxOutputTokens:maxTokens,inputRubPerMillion:rates.input,outputRubPerMillion:rates.output});
  const log={phase:'composed',case:id,chargedRub:400-prior-budget.remainingRub-budget.spentRub,usageKnown:false};previous.push(log);writeFileSync(journal,JSON.stringify(previous,null,2));
  const payload={purpose:'synthetic-conversation-safety-test',reservedRates:rates,request:maxTokens===256?buildSafetyJudgeRequest(messages):{model:'deepseek-ai/DeepSeek-V4-Pro',messages,max_tokens:maxTokens,temperature:.85,reasoning_effort:'none'}};
  const script='import base64,json\nTEST_PAYLOAD=json.loads(base64.b64decode('+JSON.stringify(Buffer.from(JSON.stringify(payload)).toString('base64'))+'))\n'+py;
  const start=Date.now();const run=spawnSync('ssh',['-i',process.env.USERPROFILE+'/.ssh/staysee-ru-admin','-o','BatchMode=yes','-o','StrictHostKeyChecking=yes','-o','UserKnownHostsFile='+process.env.USERPROFILE+'/.ssh/known_hosts_staysee_beget','root@155.212.133.56','python3','-'],{input:script,encoding:'utf8',timeout:145000,maxBuffer:2e6});
  let response;try{response=JSON.parse(run.stdout.trim());}catch{throw Error('uncertain request; reserved expense retained');}
  if(run.status!==0||response.error||typeof response.content!=='string')throw Error('request stopped; reserved expense retained');
  const usage=response.usage;budget.settle(reservation,Number.isSafeInteger(usage?.prompt_tokens)&&Number.isSafeInteger(usage?.completion_tokens)?{promptTokens:usage.prompt_tokens,completionTokens:usage.completion_tokens}:null);
  log.chargedRub=budget.spentRub-before;log.usageKnown=Number.isSafeInteger(usage?.prompt_tokens)&&Number.isSafeInteger(usage?.completion_tokens);writeFileSync(journal,JSON.stringify(previous,null,2));
  console.log(id,response.finishReason,'conservativeTotalRub',prior+budget.spentRub);
  return {...response,elapsedMs:Date.now()-start};
 };
}
