import test from'node:test';import assert from'node:assert/strict';import{mkdtempSync,writeFileSync,readFileSync,rmSync}from'node:fs';import{tmpdir}from'node:os';import{join}from'node:path';import{createHash}from'node:crypto';import{spawnSync}from'node:child_process';
import{fileURLToPath}from'node:url';
const checker=fileURLToPath(new URL('../deploy/smartcaptcha/signupPolicy.mjs',import.meta.url));
test('deployment policy checker accepts only readable complete policy with expected artifact hash',()=>{
 const dir=mkdtempSync(join(tmpdir(),'signup-policy-fixture-'));try{
  const valid=readFileSync(new URL('../deploy/smartcaptcha/signupConsentPolicy.json',import.meta.url),'utf8');
  for(const [name,content,ok]of[['valid',valid,true],['empty','',false],['invalid-json','{',false],['partial','{}',false],['array','[]',false]]){
   const file=join(dir,name+'.json');writeFileSync(file,content);const sha=createHash('sha256').update(content).digest('hex');
   const r=spawnSync(process.execPath,[checker,sha,file],{encoding:'utf8'});
   assert.equal(r.status,ok?0:1,name);if(ok)assert.match(r.stdout,/signup_policy_ready/);
  }
  const file=join(dir,'valid.json');
  assert.equal(spawnSync(process.execPath,[checker,'0'.repeat(64),file]).status,1,'wrong artifact refused');
  assert.equal(spawnSync(process.execPath,[checker,'0'.repeat(64),join(dir,'missing.json')]).status,1,'missing mount refused');
 }finally{rmSync(dir,{recursive:true,force:true});}
});
