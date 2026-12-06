import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
const path=new URL('../src/lib/billingAttempt.ts',import.meta.url),lib=existsSync(path)?await import(path.href):null;
const uid='11111111-1111-4111-8111-111111111111',key='22222222-2222-4222-8222-222222222222';
const cart={productId:'pack100',addVoice:false,offerHash:'a'.repeat(64),recurringText:'',fiscalText:'Explicit receipt terms'};
const storage=()=>{const map=new Map<string,string>();return {getItem:(k:string)=>map.get(k)??null,setItem:(k:string,v:string)=>{map.set(k,v);},removeItem:(k:string)=>{map.delete(k);},map};};

test('refused new checkout leaves no phantom persisted attempt and the existing invoice can be recovered',async()=>{
 const {createBillingApi}=await import('../src/lib/billingClient');const s=storage();
 const api=createBillingApi({baseUrl:'https://app.example.invalid',anonKey:'public',enabled:true,userId:uid,session:async()=>({userId:uid,token:'fictional'}),fetch:async()=>Response.json({error:'checkout_pending'},{status:409})});
 const c=new lib.BillingAttemptController(uid,api,s,()=>key,true);await c.init();assert.equal(await c.start(cart),null);
 assert.equal(c.state.phase,'ready');assert.equal(c.state.error,'checkout_pending');assert.equal(s.getItem('staysee:billing:'+uid),null);
});

test('lost creation response then nonresumable replay attaches the existing invoice so closure releases the attempt',async()=>{
 const {createBillingApi}=await import('../src/lib/billingClient');const s=storage();let calls=0;
 const api=createBillingApi({baseUrl:'https://app.example.invalid',anonKey:'public',enabled:true,userId:uid,session:async()=>({userId:uid,token:'fictional'}),fetch:async()=>{
  if(++calls===1)throw Error('response_lost');return Response.json({error:'checkout_not_resumable',orderId:key},{status:409});
 }});
 const c=new lib.BillingAttemptController(uid,api,s,()=>key,true);await c.init();await c.start(cart);assert.equal(c.state.attempt?.orderId,undefined);
 await c.retry();assert.equal(c.state.attempt?.orderId,key);assert.equal(c.state.attempt?.idempotencyKey,key);
 c.forgetClosedOrder(key);assert.equal(c.state.phase,'ready');assert.equal(s.getItem('staysee:billing:'+uid),null);
});
test('unknown outcome keeps one persisted attempt; retry and reload never replace its idempotency key',async()=>{
 assert.ok(lib,'missing attempt controller');const s=storage();const seen:string[]=[];
 const api={create:async(_cart:unknown,k:string)=>{assert.ok(s.getItem('staysee:billing:'+uid));seen.push(k);throw Error('network');},status:async()=>{throw Error('unused');}};
 const c=new lib.BillingAttemptController(uid,api,s,()=>key,true);await c.init();await c.start(cart);await c.retry();assert.deepEqual(seen,[key,key]);
 assert.equal(c.state.phase,'error');assert.equal(c.state.attempt.idempotencyKey,key);
 const restored=new lib.BillingAttemptController(uid,api,s,()=>{throw Error('must not create key');},true);await restored.init();await restored.start(cart);assert.equal(seen.length,2);await restored.retry();assert.deepEqual(seen,[key,key,key]);
 assert.ok(!s.getItem('staysee:billing:'+uid)?.includes('token'));
});
test('closed mode and failed storage cannot create or submit orders',async()=>{
 assert.ok(lib);let calls=0;
 const api={create:async()=>{calls++;throw Error('unexpected');},status:async()=>{throw Error('unused');}};
 const c=new lib.BillingAttemptController(uid,api,storage(),()=>key,false);await c.init();await c.start(cart);assert.equal(calls,0);
 const broken={getItem:()=>null,setItem:()=>{throw Error('storage');},removeItem:()=>{}};
 const other=new lib.BillingAttemptController(uid,api,broken,()=>key,true);await other.init();await other.start(cart);assert.equal(calls,0);assert.equal(other.state.error,'storage');
});
test('late response after disposal cannot save an order or notify another owner',async()=>{
 assert.ok(lib);const s=storage();let resolve:(v:unknown)=>void=()=>{};
 const api={create:()=>new Promise(r=>{resolve=r;}),status:async()=>{throw Error('unused');}};
 const c=new lib.BillingAttemptController(uid,api,s,()=>key,true);await c.init();const pending=c.start(cart);c.dispose();resolve({orderId:key,checkout:{fields:{InvoiceID:'2000000000001'}}});await pending;
 assert.ok(!s.getItem('staysee:billing:'+uid)?.includes('orderId'));
});
test('return needs the own saved invoice and live mode, rejects duplicates/test redirects/recovery',()=>{
 assert.ok(lib);const s=storage();s.setItem('staysee:billing:'+uid,JSON.stringify({cart,idempotencyKey:key,orderId:key,invoiceId:'2000000000001'}));
 const q='?InvId=2000000000001&Shp_mode=live&Shp_shop=StaySee_AI';
 assert.equal(lib.shouldResumeBillingReturn(q,uid,false,s),true);
 for(const query of [q+'&InvId=2',q+'&IsTest=1',q.replace('live','test'),q.replace('2000000000001','2000000000002')])assert.equal(lib.shouldResumeBillingReturn(query,uid,false,s),false);
 assert.equal(lib.shouldResumeBillingReturn(q,key,false,s),false);assert.equal(lib.shouldResumeBillingReturn(q,uid,true,s),false);
});
test('only an authoritative applied result can finish an attempt; pending and errors remain recoverable',async()=>{
 assert.ok(lib);const s=storage();s.setItem('staysee:billing:'+uid,JSON.stringify({cart,idempotencyKey:key,orderId:key,invoiceId:'2000000000001'}));
 let status='pending';const api={create:async()=>{throw Error('must not create');},status:async()=>({order:{status}})};
 const c=new lib.BillingAttemptController(uid,api,s,()=>key,true);await c.init();c.finish();assert.ok(s.getItem('staysee:billing:'+uid));
 status='expired';await c.check();c.finish();assert.ok(s.getItem('staysee:billing:'+uid));
 status='applied';await c.check();c.finish();assert.equal(s.getItem('staysee:billing:'+uid),null);assert.equal(c.state.phase,'ready');
});
test('a pending saved order can reopen the same checkout; terminal or uncertain status never restarts it',async()=>{
 assert.ok(lib);const s=storage();s.setItem('staysee:billing:'+uid,JSON.stringify({cart,idempotencyKey:key,orderId:key,invoiceId:'2000000000001'}));
 let calls=0,status='pending';const api={create:async(_cart:unknown,k:string)=>{assert.equal(k,key);calls++;return {orderId:key,checkout:{fields:{InvoiceID:'2000000000001'}}};},status:async()=>({order:{status}})};
 const c=new lib.BillingAttemptController(uid,api,s,()=>{throw Error('new key forbidden');},true);await c.init();assert.ok(await c.retry());assert.equal(calls,1);
 status='expired';await c.check();assert.equal(await c.retry(),null);assert.equal(calls,1);
});
test('known order requires verified pending and refuses a changed invoice on retry',async()=>{
 assert.ok(lib);const s=storage();s.setItem('staysee:billing:'+uid,JSON.stringify({cart,idempotencyKey:key,orderId:key,invoiceId:'2000000000001'}));
 let fail=true,calls=0;const api={create:async()=>{calls++;return {orderId:key,checkout:{fields:{InvoiceID:'2000000000002'}}};},status:async()=>{if(fail)throw Error('offline');return {order:{status:'pending'}};}};
 const c=new lib.BillingAttemptController(uid,api,s,()=>key,true);await c.init();assert.equal(await c.retry(),null);assert.equal(calls,0);
 fail=false;await c.check();assert.equal(await c.retry(),null);assert.equal(calls,1);assert.equal(c.state.attempt.invoiceId,'2000000000001');
});
test('only documented precreation rejection releases the journal for a fresh consent',async()=>{
 assert.ok(lib);const client=await import('../src/lib/billingClient');assert.ok(client.BillingPrecreationError,'missing typed refusal');
 const s=storage();const api={create:async()=>{throw new client.BillingPrecreationError('consent_mismatch');},status:async()=>{throw Error('unused');}};
 const c=new lib.BillingAttemptController(uid,api,s,()=>key,true);await c.init();await c.start(cart);assert.equal(s.getItem('staysee:billing:'+uid),null);assert.equal(c.state.phase,'ready');
 const unknown=new lib.BillingAttemptController(uid,{...api,create:async()=>{throw Error('consent_mismatch');}},s,()=>key,true);await unknown.init();await unknown.start(cart);assert.ok(s.getItem('staysee:billing:'+uid),'untrusted/plain errors cannot release unknown attempt');
});

test('a late failed status read cannot resurrect an authoritatively closed local order',async()=>{
 const s=storage();s.setItem('staysee:billing:'+uid,JSON.stringify({cart,idempotencyKey:key,orderId:key,invoiceId:'2000000000001'}));
 let rejectRead:(e:Error)=>void=()=>{};
 const c=new lib.BillingAttemptController(uid,{create:async()=>{throw Error('must not create');},status:()=>new Promise((_r,reject)=>{rejectRead=reject;})},s,()=>key,true);
 const init=c.init();c.forgetClosedOrder(key);rejectRead(Error('late network failure'));await init;
 assert.equal(c.state.phase,'ready');assert.equal(c.state.attempt,undefined);assert.equal(s.getItem('staysee:billing:'+uid),null);
});
