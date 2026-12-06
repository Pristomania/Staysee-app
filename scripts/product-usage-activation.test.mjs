import assert from 'node:assert/strict';
import {test} from 'node:test';
import {spawnSync} from 'node:child_process';
import {usageActivationProblems} from './lib/product-usage-activation.mjs';

const ready={secretReady:true,cleanupHealthy:true,proxyTrusted:true,collectorReady:true,policyPublished:true,clientReleaseReady:true,backendReleaseReady:true};
test('activation refuses each missing prerequisite without accepting truthy strings',()=>{
 for(const name of Object.keys(ready)){
  assert.deepEqual(usageActivationProblems({...ready,[name]:false}),[name]);
  assert.deepEqual(usageActivationProblems({...ready,[name]:'yes'}),[name]);
 }
});
test('activation passes only the complete matching readiness record and never mutates it',()=>{
 const input=Object.freeze({...ready});assert.deepEqual(usageActivationProblems(input),[]);assert.deepEqual(input,ready);
 assert.deepEqual(usageActivationProblems(null),Object.keys(ready));
});
test('readiness CLI refuses malformed input without echoing its contents',()=>{
 const result=spawnSync(process.execPath,['scripts/lib/product-usage-activation.mjs'],{input:'{"accidental":"SYNTHETIC_SECRET",',encoding:'utf8'});
 assert.equal(result.status,1);assert.ok(!result.stderr.includes('SYNTHETIC_SECRET'));
 assert.deepEqual(JSON.parse(result.stdout),{ready:false,missing:['invalid_readiness_record']});
});
