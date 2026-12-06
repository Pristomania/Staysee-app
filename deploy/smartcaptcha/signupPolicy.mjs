import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
const REQUIRED=['terms','pd_processing','age_18'];
const policyFile=new URL('./signupConsentPolicy.json',import.meta.url);
export function validSignupPolicy(policy){
 return !!policy&&typeof policy==='object'&&!Array.isArray(policy)&&REQUIRED.every(kind=>{
  const p=policy[kind];return p&&typeof p.version==='string'&&p.version.length<=40&&/^\d+(?:\.\d+)*$/.test(p.version)
   &&typeof p.sha256==='string'&&/^[a-f0-9]{64}$/.test(p.sha256);
 });
}
export function loadSignupPolicy(file=policyFile){
 try{return JSON.parse(readFileSync(file,'utf8'));}catch{return null;}
}
/** Deployment readiness, not runtime liveness: valid content and exact artifact. */
export function verifySignupPolicy(expectedSha,file=policyFile){
 const bytes=readFileSync(file);
 if(!/^[a-f0-9]{64}$/.test(expectedSha)||createHash('sha256').update(bytes).digest('hex')!==expectedSha||!validSignupPolicy(JSON.parse(bytes)))throw Error('signup_policy_invalid');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{verifySignupPolicy(process.argv[2]??'',process.argv[3]??policyFile);console.log('signup_policy_ready');}
 catch{console.error('signup_policy_invalid');process.exitCode=1;}
}
