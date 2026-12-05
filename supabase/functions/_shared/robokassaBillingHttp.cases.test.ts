import assert from 'node:assert/strict';import test from 'node:test';
import {createBillingHttp} from './robokassaBillingHttp.ts';
const config={enabled:false,merchantLogin:'StaySee_AI',password1:'fixture-one',password2:'fixture-two',resultEnabled:true};
const uid='11111111-1111-4111-8111-111111111111',sid='22222222-2222-4222-8222-222222222222';
const request=(body:unknown,origin='https://app.stayseeai.online')=>new Request('https://api.example.invalid/function',{method:'POST',headers:{origin,authorization:'Bearer fixture-session','content-type':'application/json'},body:typeof body==='string'?body:JSON.stringify(body)});

test('rules evidence is an optional strict pair forwarded to authenticated checkout, not a signup consent',async()=>{
 let calls=0;let seen:Record<string,unknown>={};
 const body={productId:'basic',idempotencyKey:sid,addVoice:false,offerHash:'a'.repeat(64),recurringText:'consent',fiscalText:'fiscal',quoteId:sid,useBonuses:false,referralRulesVersion:'1.2',referralRulesHash:'e'.repeat(64)};
 const handler=createBillingHttp({config:{...config,enabled:true},authenticate:async()=>({id:uid,email:'fixture@example.invalid'}),create:async()=>{throw Error('wrong route');},manage:async()=>null,referralsEnabled:true,createReferral:async(userId,value)=>{assert.equal(userId,uid);calls++;seen=value;throw Error('referral_rules_not_ready');}},'create');
 const send=(value:unknown)=>{const r=request(value);r.headers.set('x-staysee-billing-version','2');return handler(r);};
 assert.equal((await send(body)).status,409);assert.equal(seen.referralRulesHash,body.referralRulesHash);
 for(const patch of [{referralRulesHash:undefined},{referralRulesVersion:undefined},{referralRulesHash:'bad'},{accepted:true},{userId:uid}])assert.equal((await send({...body,...patch})).status,400);
 assert.equal(calls,1);
});

test('signed returns are negotiated; old clients retain their exact form and unknown versions cannot create orders',async()=>{
 let calls=0;
 const receipt=JSON.stringify({sno:'usn_income',items:[{name:'Plan',quantity:1,sum:2490,payment_method:'full_payment',payment_object:'service',tax:'none'}]});
 const order={id:sid,invoice_id:2000000000000,merchant_login:'StaySee_AI',mode:'live',product_id:'basic',product_name:'Plan',amount_kopecks:249000,base_amount_kopecks:249000,voice_amount_kopecks:0,status:'pending',phase:'initial',add_voice:false,receipt_json:receipt,expires_at:'2099-12-01T00:00:00Z'};
 const handle=createBillingHttp({config:{...config,enabled:true},authenticate:async()=>({id:uid,email:'fictional@example.invalid'}),create:async()=>{calls++;return order;},manage:async()=>null},'create');
 const body={productId:'basic',addVoice:false,idempotencyKey:sid,offerHash:'a'.repeat(64),recurringText:'Consent',fiscalText:'Terms'};
 const old=await handle(request(body,'https://staysee.ru'));assert.equal(old.status,200);assert.equal((await old.json()).checkout.fields.SuccessUrl2,undefined);
 const modern=request(body,'https://staysee.ru');modern.headers.set('x-staysee-return-version','1');const res=await handle(modern);assert.equal(res.status,200);assert.equal((await res.json()).checkout.fields.SuccessUrl2,'https://staysee.ru/');
 const unknown=request(body);unknown.headers.set('x-staysee-return-version','2');assert.equal((await handle(unknown)).status,400);assert.equal(calls,2);
});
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
