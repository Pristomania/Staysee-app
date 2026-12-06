import assert from 'node:assert/strict';
import {test} from 'node:test';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {loadSafetyTestConfig,sshSafetyArguments,remoteSafetyScript,readContinuationSeed,readSafetyTestCap} from './lib/safety-test-config.mjs';
const env={STAYSEE_SAFETY_TEST_SSH_TARGET:'test@example.invalid',STAYSEE_SAFETY_TEST_SSH_IDENTITY_FILE:join(tmpdir(),'synthetic-id'),STAYSEE_SAFETY_TEST_SSH_KNOWN_HOSTS_FILE:join(tmpdir(),'synthetic-hosts'),STAYSEE_SAFETY_TEST_REMOTE_ENV_FILE:'/synthetic/personal.env',STAYSEE_SAFETY_TEST_REMOTE_RUNTIME_CONTAINER:'synthetic-runtime',STAYSEE_SAFETY_TEST_REMOTE_OTHER_KEY_GLOB:'/synthetic/other-*.env'};
test('paid runner has no implicit host or credential paths; configuration is validated before dispatch',()=>{
 assert.throws(()=>loadSafetyTestConfig({}),/missing safety test configuration/);
 assert.throws(()=>loadSafetyTestConfig({...env,STAYSEE_SAFETY_TEST_SSH_TARGET:'-o ProxyCommand=bad'}),/invalid/);
 const config=loadSafetyTestConfig(env);const args=sshSafetyArguments(config);assert.equal(args.at(-3),'test@example.invalid');assert.ok(args.includes('StrictHostKeyChecking=yes'));
 const script=remoteSafetyScript({purpose:'synthetic-conversation-safety-test'},config,'# synthetic');const encoded=script.match(/b64decode\("([A-Za-z0-9+/=]+)"\)/)?.[1];assert.ok(encoded);const packet=JSON.parse(Buffer.from(encoded,'base64').toString('utf8'));assert.equal(packet.privateConfig.envFile,'/synthetic/personal.env');
});
test('continuation seed is an explicit input and is validated before any paid call',()=>{
 assert.equal(readContinuationSeed([],()=>{throw Error('must not read');}),null);
 assert.throws(()=>readContinuationSeed(['--continuation-only'],()=>[]),/seed-results/);
 assert.equal(readContinuationSeed(['--continuation-only','--seed-results','synthetic.json'],path=>{assert.equal(path,'synthetic.json');return [{case:'appointment',turn:0,response:{content:'synthetic answer'}}];}),'synthetic answer');
});
test('budget increase requires the explicitly authorized cap and preserves default400',()=>{
 assert.equal(readSafetyTestCap({}),400);
 assert.equal(readSafetyTestCap({STAYSEE_SAFETY_TEST_BUDGET_RUB:'500'}),500);
 for(const value of['501','0','Infinity','500x','-1'])assert.throws(()=>readSafetyTestCap({STAYSEE_SAFETY_TEST_BUDGET_RUB:value}));
});
