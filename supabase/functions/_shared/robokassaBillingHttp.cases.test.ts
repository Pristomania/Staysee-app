import assert from 'node:assert/strict';import test from 'node:test';
import {billingIdentity,createBillingHttp} from './robokassaBillingHttp.ts';
const config={enabled:false,merchantLogin:'StaySee_AI',password1:'fixture-one',password2:'fixture-two',resultEnabled:true};
const uid='11111111-1111-4111-8111-111111111111',sid='22222222-2222-4222-8222-222222222222';
const request=(body:unknown,origin='https://app.stayseeai.online')=>new Request('https://api.example.invalid/function',{method:'POST',headers:{origin,authorization:'Bearer fixture-session','content-type':'application/json'},body:typeof body==='string'?body:JSON.stringify(body)});
test('cancellation remains usable while creating payments is disabled; identity comes from session only',async()=>{
 let seen='';const deps={config,authenticate:async()=>({id:uid,email:'person@example.invalid'}),create:async()=>{throw Error('must not create');},manage:async(r:Request,id:string|null)=>{seen=r.headers.get('authorization')+':'+id;return {id,autoRenew:false};}};
 const cancel=createBillingHttp(deps,'subscription');const res=await cancel(request({subscriptionId:sid}));assert.equal(res.status,200);assert.equal(seen,'Bearer fixture-session:'+sid);assert.deepEqual(await res.json(),{id:sid,autoRenew:false});
 assert.equal((await createBillingHttp(deps,'create')(request({}))).status,503);
 assert.equal((await cancel(request({subscriptionId:sid,userId:uid}))).status,400);
});
test('guest, foreign origin, malformed/oversize/duplicate bodies cannot reach billing storage',async()=>{
 let calls=0;const deps={config:{...config,enabled:true},authenticate:async()=>null,create:async()=>{calls++;return {};},manage:async()=>{calls++;return {};}};
 const handle=createBillingHttp(deps,'subscription');assert.equal((await handle(request({subscriptionId:sid}))).status,401);
 const auth=createBillingHttp({...deps,authenticate:async()=>({id:uid,email:'person@example.invalid'})},'subscription');
 assert.equal((await auth(request({subscriptionId:sid},'https://evil.invalid'))).status,403);
 for(const raw of ['{"subscriptionId":"'+sid+'","subscriptionId":"'+sid+'"}','{"subscriptionId":','x'.repeat(9000)]) assert.ok([400,413].includes((await auth(request(raw))).status));
 assert.equal(calls,0);
});
test('unknown database errors never disclose secrets and safe conflicts are actionable',async()=>{
 const deps={config,authenticate:async()=>({id:uid,email:'person@example.invalid'}),create:async()=>({}),manage:async()=>{throw Error('postgres://PASSWORD@private.server');}};
 const res=await createBillingHttp(deps,'subscription')(request({subscriptionId:sid}));assert.equal(res.status,503);assert.equal((await res.text()).includes('PASSWORD'),false);
});
test('checkout cannot touch SQL unless both signatures and ResultURL are usable',async()=>{
 let storage=0;const deps={authenticate:async()=>({id:uid,email:'person@example.invalid'}),create:async()=>{storage++;return {};},manage:async()=>({autoRenew:false})};
 for(const change of [{resultEnabled:false},{password2:''},{password2:'fixture-one'},{password1:''},{merchantLogin:'StaySeeAI'},{testPasswords:['fixture-two']}]){
  const res=await createBillingHttp({...deps,config:{...config,enabled:true,...change}},'create')(request({}));assert.equal(res.status,503);
 }
 assert.equal(storage,0);
});
// 02.12.2026: a sign-in service that does not answer is "temporarily unavailable" (503), never "not signed in" (401): under load the person
// would otherwise be told to sign in again while the payment screen was only waiting for a busy service.
test('a busy sign-in service is unavailable (503), a refused session is 401, a good session passes',async()=>{
 const person={id:uid,email:'person@example.invalid'},noWait=async()=>{};
 let asked=0;
 const busy=async()=>{asked++;return {user:null,error:{status:504,message:'upstream timeout'}};};
 await assert.rejects(billingIdentity('Bearer fixture-session',busy,noWait),/auth_unavailable/);
 assert.equal(asked,2,'asked once more before giving up');
 const deps={config,authenticate:(r:Request)=>billingIdentity(r.headers.get('authorization'),busy,noWait),create:async()=>({}),manage:async()=>({})};
 const res=await createBillingHttp(deps,'subscription')(request({subscriptionId:sid}));
 assert.equal(res.status,503);assert.deepEqual(await res.json(),{error:'temporarily_unavailable'});
 const refused=async()=>({user:null,error:{status:401,message:'bad jwt'}});
 assert.equal(await billingIdentity('Bearer fixture-session',refused,noWait),null);
 assert.equal(await billingIdentity(null,refused,noWait),null);
 assert.deepEqual(await billingIdentity('Bearer fixture-session',async()=>({user:person,error:null}),noWait),person);
 assert.equal(await billingIdentity('Bearer fixture-session',async()=>({user:{id:uid,email:null},error:null}),noWait),null,'no e-mail, no checkout');
});
