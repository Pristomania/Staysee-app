import test from 'node:test';import assert from 'node:assert/strict';import http from 'node:http';
import type{AddressInfo}from'node:net';
import {createGateway} from '../deploy/smartcaptcha/gateway.mjs';
import {OFFER_META} from '../src/content/legal/offer';import {CONSENT_META} from '../src/content/legal/consent';
import {AGE_18_META,signUpConsentMetadata} from '../src/lib/consents';
import {buildLegalFiles} from './build-legal-content.mjs';
const proof=()=>structuredClone(signUpConsentMetadata({terms:{version:OFFER_META.version,sha256:OFFER_META.sha256},pd_processing:{version:CONSENT_META.version,sha256:CONSENT_META.sha256},age_18:AGE_18_META},'fixture'));
const port=(server:http.Server)=>(server.address()as AddressInfo).port;
test('all public creation paths require complete current proofs, without requiring marketing or changing metadata',async t=>{
 const received:Record<string,unknown>[]=[];
 const upstream=http.createServer(async(req,res)=>{let text='';for await(const c of req)text+=c;received.push(text?JSON.parse(text):{});res.end('{}');});
 await new Promise<void>(r=>upstream.listen(0,'127.0.0.1',r));
 const gate=createGateway({upstream:`http://127.0.0.1:${port(upstream)}`,secret:'fixture',signupMode:'restricted',signupEmail:'fixture@example.invalid',validate:async()=>({status:'ok',host:'staysee.ru'})});
 await new Promise<void>(r=>gate.listen(0,'127.0.0.1',r));t.after(()=>{for(const s of[gate,upstream]){s.closeAllConnections();s.close();}});
 const post=(path:string,data:unknown,extra={})=>fetch(`http://127.0.0.1:${port(gate)}`+path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({email:'fixture@example.invalid',password:'fictional-long-password',data,gotrue_meta_security:{captcha_token:'fixture'},...extra})});
 const partial={consents:{terms:proof().consents.terms,pd_processing:proof().consents.pd_processing}};
 const stale=proof();stale.consents.terms={version:'0',sha256:'a'.repeat(64)};
 const declined={consents:{...proof().consents,age_18:{...AGE_18_META,accepted:false}}};
 for(const path of ['/signup','/signup/','/otp','/magiclink'])for(const data of[undefined,{},null,[],{consents:false},partial,stale,declined]){
  const before=received.length,res=await post(path,data);assert.equal(res.status,400,`${path} malformed/absent proof`);assert.equal(received.length,before);
 }
 assert.equal((await post('/signup',proof(),{Data:{}})).status,400,'Go Data alias cannot override validated data');
 assert.equal((await post('/signup',proof(),{DATA:{}})).status,400);
 const valid={...proof(),referral_code:'fictional-invitation',extra:'preserved'};
 assert.equal((await post('/signup',valid)).status,200);assert.deepEqual(received.at(-1)?.data,valid);
 assert.equal((received.at(-1)?.data as {consents:Record<string,unknown>}).consents.email_marketing,undefined);
 const marketing={consents:{...proof().consents,email_marketing:{accepted:true,version:'1',sha256:'a'.repeat(64)}}};
 assert.equal((await post('/otp',marketing,{create_user:true})).status,200);
 for(const path of ['/recover','/resend']){assert.equal((await post(path,undefined)).status,200);assert.equal((await post(path,undefined,{Data:{ignored:true}})).status,200);}
 assert.equal((await post('/otp',undefined,{create_user:false,Data:{ignored:true}})).status,200);
 assert.equal((await post('/token?grant_type=password',undefined,{Data:{ignored:true}})).status,200);
 assert.equal((await fetch(`http://127.0.0.1:${port(gate)}/verify?token=fictional`)).status,200);
});

test('legal generation produces gateway proofs identical to the current client documents and age text',()=>{
 const content=buildLegalFiles()['deploy/smartcaptcha/signupConsentPolicy.json'];assert.ok(content,'generated gateway policy missing');
 const policy=JSON.parse(content);
 assert.deepEqual(policy,{terms:{version:OFFER_META.version,sha256:OFFER_META.sha256},pd_processing:{version:CONSENT_META.version,sha256:CONSENT_META.sha256},age_18:AGE_18_META});
});

test('invalid or missing publication policy closes only creation, preserving ordinary login and recovery',async t=>{
 const upstream=http.createServer((req,res)=>res.end('{}'));await new Promise<void>(r=>upstream.listen(0,'127.0.0.1',r));t.after(()=>{upstream.closeAllConnections();upstream.close();});
 for(const consentPolicy of[null,{},[],{terms:{version:'1',sha256:'bad'}}]){
  const gate=createGateway({upstream:`http://127.0.0.1:${port(upstream)}`,secret:'fixture',signupMode:'open',consentPolicy,validate:async()=>({status:'ok',host:'staysee.ru'})});
  await new Promise<void>(r=>gate.listen(0,'127.0.0.1',r));
  try{
   const base=`http://127.0.0.1:${port(gate)}`;
   const post=(path:string)=>fetch(base+path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({email:'fixture@example.invalid',password:'fictional',gotrue_meta_security:{captcha_token:'fixture'},data:proof()})});
   const res=await post('/signup');assert.equal(res.status,503);assert.equal((await res.json()).error_code,'signup_consents_unavailable');
   assert.equal((await post('/token?grant_type=password')).status,200);assert.equal((await post('/recover')).status,200);
  }finally{gate.closeAllConnections();gate.close();}
 }
});
