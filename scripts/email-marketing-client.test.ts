import test from'node:test';import assert from'node:assert/strict';import{existsSync}from'node:fs';import{createHash}from'node:crypto';
import{signUpConsentMetadata}from'../src/lib/consents';
const path=new URL('../src/lib/emailMarketing.ts',import.meta.url),lib=existsSync(path)?await import(path.href):null;
const docPath=new URL('../src/content/marketingConsent.ts',import.meta.url),doc=existsSync(docPath)?await import(docPath.href):null;
const uid='11111111-1111-4111-8111-111111111111';
test('only explicit optional signup optin sends the exact document proof; unchecked signup remains unchanged',()=>{
 assert.ok(doc,'missing separate marketing consent text');const consent={terms:{version:'1',sha256:'a'.repeat(64)},pd_processing:{version:'1',sha256:'b'.repeat(64)},age_18:{version:'1',sha256:'c'.repeat(64)}};
 assert.equal('email_marketing' in signUpConsentMetadata(consent,'fixture').consents,false);
 const chosen=signUpConsentMetadata({...consent,email_marketing:doc.EMAIL_MARKETING_META},'fixture');assert.deepEqual(chosen.consents.email_marketing,{accepted:true,...doc.EMAIL_MARKETING_META});
 assert.equal(createHash('sha256').update(doc.EMAIL_MARKETING_TEXT).digest('hex'),doc.EMAIL_MARKETING_META.sha256);
});
test('wrong owner or aborted action cannot read/write another account marketing preferences',async()=>{
 assert.ok(lib,'missing owner-bound marketing API');let calls=0;let session={userId:'other',token:'foreign'};
 const api=lib.createEmailMarketingApi({userId:uid,session:async()=>session,request:async()=>{calls++;return {enabled:false,updatedAt:null};}});
 await assert.rejects(api.get(new AbortController().signal),/session_changed/);assert.equal(calls,0);
 session={userId:uid,token:'own'};const a=new AbortController();a.abort();await assert.rejects(api.set(true,a.signal));assert.equal(calls,0);
});
test('optin proof is exact, withdrawal needs no stale proof, and a late owner change is ignored',async()=>{
 assert.ok(lib);assert.ok(doc);let session={userId:uid,token:'own'};const seen:unknown[]=[];
 const api=lib.createEmailMarketingApi({userId:uid,session:async()=>session,request:async(name:unknown,args:Record<string,unknown>,token:unknown)=>{seen.push({name,args,token});return {enabled:args.p_enabled,updatedAt:'2026-12-03T00:00:00Z'};},userAgent:()=> 'fixture'});
 await api.set(true,new AbortController().signal);assert.deepEqual(seen[0],{name:'set_my_email_marketing',args:{p_enabled:true,p_version:'1',p_sha256:doc.EMAIL_MARKETING_META.sha256,p_user_agent:'fixture'},token:'own'});
 await api.set(false,new AbortController().signal);assert.deepEqual(seen[1],{name:'set_my_email_marketing',args:{p_enabled:false,p_version:null,p_sha256:null,p_user_agent:'fixture'},token:'own'});
 const late=lib.createEmailMarketingApi({userId:uid,session:async()=>session,request:async()=>{session={userId:'other',token:'new'};return {enabled:false,updatedAt:null};}});
 await assert.rejects(late.get(new AbortController().signal),/session_changed/);
});
