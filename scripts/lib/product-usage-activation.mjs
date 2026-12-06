import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';

const REQUIRED=['secretReady','cleanupHealthy','proxyTrusted','collectorReady','policyPublished','clientReleaseReady','backendReleaseReady'];
/** Fail closed: only checks a non-secret readiness record; never changes switches. */
export function usageActivationProblems(input){
 return REQUIRED.filter(name=>input?.[name]!==true);
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{
  let body='';for await(const chunk of process.stdin){body+=chunk;if(body.length>4096)throw Error('invalid_record');}
  const missing=usageActivationProblems(JSON.parse(body));
  process.stdout.write(JSON.stringify({ready:missing.length===0,missing})+'\n');
  process.exitCode=missing.length?1:0;
 }catch{
  process.stdout.write(JSON.stringify({ready:false,missing:['invalid_readiness_record']})+'\n');process.exitCode=1;
 }
}
