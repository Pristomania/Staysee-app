import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
const path=new URL('../src/lib/billingClient.ts',import.meta.url);
const lib=existsSync(path)?await import(path.href):null;
const user='11111111-1111-4111-8111-111111111111',order='22222222-2222-4222-8222-222222222222';
const cart={productId:'basic',addVoice:false,offerHash:'a'.repeat(64),recurringText:'Explicit monthly consent',fiscalText:'Explicit receipt terms'};

test('unresolved earlier checkout is an explicit precreation refusal, not an ambiguous new payment',async()=>{
 const api=lib.createBillingApi({baseUrl:'https://app.example.invalid',anonKey:'public',enabled:true,userId:user,session:async()=>({userId:user,token:'fictional'}),fetch:async()=>Response.json({error:'checkout_pending'},{status:409})});
 await assert.rejects(api.create(cart,order,new AbortController().signal),e=>e instanceof lib.BillingPrecreationError&&e.message==='checkout_pending');
});
test('subscription read retries once with the refreshed token only for the same current user',async()=>{
 let sessions=0,calls=0;const tokens:string[]=[];
 const api=lib.createBillingApi({baseUrl:'https://app.example.invalid',anonKey:'public',enabled:true,userId:user,session:async()=>({userId:user,token:++sessions===1?'old-token':'new-token'}),fetch:async(_url:RequestInfo|URL,init?:RequestInit)=>{calls++;tokens.push(new Headers(init?.headers).get('authorization')!);return Response.json(null);}});
 assert.equal(await api.subscription(new AbortController().signal),null);assert.equal(calls,2);assert.deepEqual(tokens,['Bearer old-token','Bearer new-token']);
});
test('subscription read never retries across an account change and bounds repeated refresh to two reads',async()=>{
 let calls=0,sessions=0;const options={baseUrl:'https://app.example.invalid',anonKey:'public',enabled:true,userId:user,fetch:async()=>{calls++;return Response.json(null);}};
 const switched=lib.createBillingApi({...options,session:async()=>({userId:++sessions===1?user:order,token:'token'})});await assert.rejects(switched.subscription(new AbortController().signal),/session_changed/);assert.equal(calls,1);
 calls=0;sessions=0;const rotating=lib.createBillingApi({...options,session:async()=>({userId:user,token:'token-'+(++sessions)})});await assert.rejects(rotating.subscription(new AbortController().signal),/session_changed/);assert.equal(calls,2);
});
test('refresh never automatically replays creating a payment or cancelling renewal',async()=>{
 for(const action of ['create','cancel'] as const){
  let calls=0,sessions=0;const api=lib.createBillingApi({baseUrl:'https://app.example.invalid',anonKey:'public',enabled:true,userId:user,session:async()=>({userId:user,token:'token-'+(++sessions)}),fetch:async()=>{calls++;return Response.json(action==='create'?{orderId:order,checkout:checkout()}:{id:order,autoRenew:false});}});
  await assert.rejects(action==='create'?api.create(cart,order,new AbortController().signal):api.cancel(order,new AbortController().signal),/session_changed/);assert.equal(calls,1);
 }
});
test('new checkout client explicitly negotiates the signed same-origin return protocol',async()=>{
 let version:string|null=null;
 const api=lib.createBillingApi({baseUrl:'https://app.example.invalid/supabase',anonKey:'public',enabled:true,userId:user,session:async()=>({userId:user,token:'fictional-user-token'}),fetch:async(_url:RequestInfo|URL,init?:RequestInit)=>{version=new Headers(init?.headers).get('x-staysee-return-version');return Response.json({orderId:order,checkout:checkout()});}});
 await api.create(cart,order,new AbortController().signal);assert.equal(version,'1');
});
function checkout(){return {action:'https://auth.robokassa.ru/Merchant/Index.aspx',method:'POST',fields:{MerchantLogin:'StaySee_AI',InvoiceID:'2000000000001',OutSum:'2490.00',Description:'StaySee basic',Receipt:encodeURIComponent(JSON.stringify({sno:'usn_income',items:[{name:'StaySee basic',quantity:1,sum:2490,payment_method:'full_payment',payment_object:'service',tax:'none'}]})),Email:'fictional@example.invalid',Culture:'ru',Encoding:'utf-8',Shp_mode:'live',Shp_shop:'StaySee_AI',SignatureValue:'b'.repeat(64),ExpirationDate:'2099-12-01T00:00:00Z',Recurring:'true'}};}

test('checkout preserves signed fixed return URLs and rejects partial, external or non-GET destinations',()=>{
 assert.ok(lib);const base=checkout();
 const fields={...base.fields,SuccessUrl2:'https://staysee.ru/',SuccessUrl2Method:'GET',FailUrl2:'https://staysee.ru/',FailUrl2Method:'GET'};
 assert.deepEqual(lib.validateBillingCheckout({...base,fields},cart).fields,fields);
 for(const patch of [{SuccessUrl2:'https://outside.example.invalid/'},{SuccessUrl2:'https://staysee.ru/?token=secret'},{FailUrl2:'https://app.stayseeai.online/'},{SuccessUrl2Method:'POST'}])assert.throws(()=>lib.validateBillingCheckout({...base,fields:{...fields,...patch}},cart));
 const partial=Object.fromEntries(Object.entries(fields).filter(([key])=>key!=='FailUrl2'));assert.throws(()=>lib.validateBillingCheckout({...base,fields:partial},cart));
});
test('closed creation makes no transport call but reading and cancellation remain available',async()=>{
 assert.ok(lib,'missing billing client');let calls=0;
 const api=lib.createBillingApi({baseUrl:'https://app.example.invalid/supabase',anonKey:'public',enabled:false,userId:user,session:async()=>({userId:user,token:'fictional-user-token'}),fetch:async(_url:RequestInfo|URL,init?:RequestInit)=>{calls++;return Response.json(init?.method==='GET'?null:{id:order,autoRenew:false});}});
 await assert.rejects(api.create(cart,order,new AbortController().signal),/payments_disabled/);assert.equal(calls,0);
 assert.equal(await api.subscription(new AbortController().signal),null);
 assert.equal(await api.cancel(order,new AbortController().signal),true);assert.equal(calls,2);
});
test('checkout rejects test/renewal/wrong amount or arbitrary destination and validates plan versus pack',()=>{
 assert.ok(lib);assert.deepEqual(lib.validateBillingCheckout(checkout(),cart),checkout());
 for(const change of [{IsTest:'1'},{PreviousInvoiceID:'2000000000000'},{OutSum:'2491.00'},{Recurring:'false'},{Shp_shop:'Other'}])assert.throws(()=>lib.validateBillingCheckout({...checkout(),fields:{...checkout().fields,...change}},cart));
 assert.throws(()=>lib.validateBillingCheckout({...checkout(),action:'https://unrelated.example.invalid'},cart));
 assert.throws(()=>lib.validateBillingCheckout(checkout(),{...cart,productId:'pack100',recurringText:''}));
});
test('API pins both sides of a response to the same current session and requires exact cancellation confirmation',async()=>{
 assert.ok(lib);let n=0;
 const api=lib.createBillingApi({baseUrl:'https://app.example.invalid',anonKey:'public',enabled:true,userId:user,session:async()=>({userId:++n===1?user:order,token:'fictional'}),fetch:async()=>Response.json({orderId:order,checkout:checkout()})});
 await assert.rejects(api.create(cart,order,new AbortController().signal),/session_changed/);
 const bad=lib.createBillingApi({baseUrl:'https://app.example.invalid',anonKey:'public',enabled:false,userId:user,session:async()=>({userId:user,token:'fictional'}),fetch:async()=>Response.json({id:order,autoRenew:true})});
 await assert.rejects(bad.cancel(order,new AbortController().signal),/invalid_response/);
});
test('pending subscription is not fabricated into paid access and malformed amounts or pending lists fail closed',()=>{
 assert.ok(lib);
 const pending={id:order,planId:'basic',autoRenew:true,accessUntil:null,nextChargeAt:null,nextAmountRub:2490,status:'pending',pendingSubscriptions:[{id:order,planId:'basic',autoRenew:true,status:'pending'}]};
 assert.equal(lib.parseSubscription(pending).accessUntil,null);
 for(const patch of [{nextAmountRub:-1},{accessUntil:'yesterday'},{status:'active'},{pendingSubscriptions:[...pending.pendingSubscriptions,...pending.pendingSubscriptions]}])assert.throws(()=>lib.parseSubscription({...pending,...patch}));
});
test('deadline also bounds a session provider that never responds',{timeout:150},async()=>{
 assert.ok(lib);
 const api=lib.createBillingApi({baseUrl:'https://app.example.invalid',anonKey:'public',enabled:false,userId:user,session:()=>new Promise(()=>{}),timeoutMs:15,fetch:async()=>{throw Error('must not fetch');}});
 await assert.rejects(api.subscription(new AbortController().signal),/timeout/);
});
test('SQL failed state preserves pending subscription controls and rejects impossible renewal states',()=>{
 assert.ok(lib);const failed={id:order,planId:'basic',autoRenew:false,accessUntil:null,nextChargeAt:null,nextAmountRub:2490,status:'failed',pendingSubscriptions:[{id:user,planId:'premium',autoRenew:true,status:'pending'}]};
 assert.equal(lib.parseSubscription(failed).pendingSubscriptions[0].autoRenew,true);
 for(const change of [{status:'expired'},{autoRenew:true},{status:'cancelled',autoRenew:true},{status:'replaced',autoRenew:true}])assert.throws(()=>lib.parseSubscription({...failed,...change}));
});
test('only explicit create conflict responses become safe precreation refusals; oversized bodies fail closed',async()=>{
 assert.ok(lib);const options={baseUrl:'https://app.example.invalid',anonKey:'public',enabled:true,userId:user,session:async()=>({userId:user,token:'fictional'})};
 const refused=lib.createBillingApi({...options,fetch:async()=>Response.json({error:'consent_mismatch'},{status:409})});
 await assert.rejects(refused.create(cart,order,new AbortController().signal),lib.BillingPrecreationError);
 const unknown=lib.createBillingApi({...options,fetch:async()=>Response.json({error:'consent_mismatch'},{status:500})});
 await assert.rejects(unknown.create(cart,order,new AbortController().signal),(e:unknown)=>e instanceof Error&&!(e instanceof lib.BillingPrecreationError));
 const huge=lib.createBillingApi({...options,fetch:async()=>new Response(' '.repeat(40000))});
 await assert.rejects(huge.subscription(new AbortController().signal));
});
