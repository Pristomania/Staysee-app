import assert from 'node:assert/strict';import test from 'node:test';import {createHash} from 'node:crypto';
import {providerOperationState,billingWorkerAuthorized} from './robokassaBillingWorker.ts';
test('scheduler needs both explicit enablement and its separate strong secret, never a browser request',()=>{
 const secret='a'.repeat(64),req=new Request('https://api.example.invalid/worker',{method:'POST',headers:{authorization:'Bearer '+secret}});
 assert.equal(billingWorkerAuthorized(req,true,secret),true);assert.equal(billingWorkerAuthorized(req,false,secret),false);
 assert.equal(billingWorkerAuthorized(req,true,'b'.repeat(64)),false);assert.equal(billingWorkerAuthorized(req,true,'short'),false);
 assert.equal(billingWorkerAuthorized(new Request(req,{headers:{authorization:'Bearer '+secret,origin:'https://app.stayseeai.online'}}),true,secret),false);
});
test('server state query signs invoice with password2; XML cannot itself grant access',async()=>{
 const code=await providerOperationState('2000000000000',{merchantLogin:'StaySee_AI',password2:'fixture-two'},async(url,init)=>{
 assert.equal(url,'https://auth.robokassa.ru/Merchant/WebService/Service.asmx/OpStateExt');assert.equal(init.method,'POST');const body=new URLSearchParams(String(init.body));
 assert.equal(body.get('Signature'),createHash('sha256').update('StaySee_AI:2000000000000:fixture-two').digest('hex'));
 return new Response('<OperationStateResponse xmlns="http://merchant.roboxchange.com/WebService/"><Result><Code>0</Code></Result><State><Code>100</Code></State><Info><OutSum>2412.33</OutSum></Info></OperationStateResponse>');});
 assert.equal(code,100);
});
test('unknown, contradictory, oversize or external-entity XML is never treated as success/failure',async()=>{
 for(const xml of ['<Result><Code>1000</Code></Result>','<Result><Code>0</Code></Result><State><Code>999</Code></State>',
  '<Result><Code>0</Code></Result><State><Code>100</Code><Code>60</Code></State>','<!DOCTYPE x [<!ENTITY file SYSTEM "file:///private">]><Result><Code>0</Code></Result><State><Code>60</Code></State>','x'.repeat(17000)]){
 assert.equal(await providerOperationState('2000000000000',{merchantLogin:'StaySee_AI',password2:'fixture-two'},async()=>new Response(xml)),null);
 }
});
test('authoritative invoice absence is distinct from transport uncertainty',async()=>{
 assert.equal(await providerOperationState('2000000000000',{merchantLogin:'StaySee_AI',password2:'fixture-two'},async()=>new Response('<OperationStateResponse><Result><Code>3</Code></Result></OperationStateResponse>')),-3);
});
test('response body that never finishes is cancelled by the real provider deadline',{timeout:20000},async()=>{
 let cancelled=false;const code=await providerOperationState('2000000000000',{merchantLogin:'StaySee_AI',password2:'fixture-two'},async()=>new Response(new ReadableStream({cancel(){cancelled=true;}})));
 assert.equal(code,null);assert.equal(cancelled,true);
});
