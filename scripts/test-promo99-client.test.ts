import assert from 'node:assert/strict';
import {test} from 'node:test';
import {parseReferralQuote,parseReferralWallet} from '../src/lib/referralParsing';
import {createReferralApi} from '../src/lib/referralClient';
import {validBillingCart,validateBillingCheckout,parseSubscription,createBillingApi,BillingPrecreationError} from '../src/lib/billingClient';
import {BillingAttemptController} from '../src/lib/billingAttempt';
import {listBillingRenewals,dispatchBillingRenewal} from '../supabase/functions/_shared/robokassaBillingWorker';
import {createReferralHttp} from '../supabase/functions/_shared/referralHttp';
const id='11111111-1111-4111-8111-111111111111';
const q={id,productId:'basic' as const,addVoice:false,grossKopecks:249000,welcomeDiscountKopecks:0,bonusDiscountKopecks:0,payableKopecks:2490,promoDiscountKopecks:246510,testRenewalMinutes:10,testRecurringText:'Тестовая подписка: 24,90 ₽, одно списание через 10 минут.',expiresAt:'2099-12-01T00:00:00Z',renewalPriceKopecks:2490};
test('validated promo quote permits exact discounted checkout but rejects altered math, stacking and missing test consent',()=>{
 assert.equal(parseReferralQuote(q).payableKopecks,2490);
 for(const patch of [{payableKopecks:1},{promoDiscountKopecks:246509},{bonusDiscountKopecks:1,payableKopecks:2489},{welcomeDiscountKopecks:1,payableKopecks:2489},{testRenewalMinutes:1},{testRecurringText:''}])assert.throws(()=>parseReferralQuote({...q,...patch}));
 const cart={productId:'basic' as const,addVoice:false,offerHash:'a'.repeat(64),recurringText:q.testRecurringText,fiscalText:'fiscal',referral:{quote:parseReferralQuote(q),useBonuses:false}};
 assert.equal(validBillingCart(cart),true);assert.equal(validBillingCart({...cart,recurringText:'ordinary full-price consent'}),false);
 const fields={MerchantLogin:'StaySee_AI',InvoiceID:'2000000000001',OutSum:'24.90',Description:'StaySee basic',Receipt:encodeURIComponent(JSON.stringify({sno:'usn_income',items:[{name:'StaySee basic',quantity:1,sum:24.9,payment_method:'full_payment',payment_object:'service',tax:'none'}]})),Email:'fictional@example.invalid',Culture:'ru',Encoding:'utf-8',Shp_mode:'live',Shp_shop:'StaySee_AI',SignatureValue:'b'.repeat(64),ExpirationDate:'2099-12-01T00:00:00Z',Recurring:'true'};
 assert.equal(validateBillingCheckout({action:'https://auth.robokassa.ru/Merchant/Index.aspx',method:'POST',fields},cart).fields.OutSum,'24.90');
 assert.throws(()=>validateBillingCheckout({action:'https://auth.robokassa.ru/Merchant/Index.aspx',method:'POST',fields:{...fields,OutSum:'2490.00'}},cart));
});
test('revoked grant before order creation clears the uncreated attempt instead of stranding the browser',async()=>{
 const cart={productId:'basic' as const,addVoice:false,offerHash:'a'.repeat(64),recurringText:q.testRecurringText,fiscalText:'fiscal',referral:{quote:parseReferralQuote(q),useBonuses:false}};
 const api=createBillingApi({baseUrl:'https://example.invalid/supabase',anonKey:'public',userId:id,session:async()=>({userId:id,token:'fictional'}),enabled:true,fetch:async()=>Response.json({error:'test_promo_unavailable'},{status:409})});
 await assert.rejects(api.create(cart,id,new AbortController().signal),e=>e instanceof BillingPrecreationError);
 const m=new Map<string,string>(),storage={getItem:(k:string)=>m.get(k)??null,setItem:(k:string,v:string)=>{m.set(k,v);},removeItem:(k:string)=>{m.delete(k);}};
 const c=new BillingAttemptController(id,{create:api.create,status:async()=>{throw Error('must not poll uncreated order');}},storage,()=>id,true);
 try{await c.init();await c.start(cart);assert.equal(c.state.phase,'ready');assert.equal(c.state.attempt,undefined);assert.equal(m.size,0);}finally{c.dispose();}
});
test('worker cleans test-only stale or interrupted attempts before applying its limited shortlist',async()=>{
 const calls:string[]=[];
 const rows=await listBillingRenewals({query:async(sql)=>{calls.push(sql);return {rows:[]};}},true,true);
 assert.deepEqual(rows,[]);assert.match(calls[0],/pause_stale_test_promos/);assert.match(calls[1],/SELECT s.id/);
 assert.match(calls[2],/list_due_test_promo_renewals/);
});
test('closed-test recipient fallback requires opt-in when ordinary renewal recipient is unavailable',async()=>{
 const session={query:async(sql:string)=>{
  if(sql.includes('pg_try_advisory_lock'))return {rows:[{locked:true,pid:1}]};
  if(sql.includes('pg_advisory_unlock'))return {rows:[{value:true}]};
  if(sql.includes('SELECT user_id AS value'))return {rows:[{value:id}]};
  if(sql.includes('billing_renewal_dispatch_email'))return {rows:[]};
  if(sql.includes('test_promo_dispatch_email'))return {rows:[{value:'fictional@example.invalid'}]};
  if(sql.includes('prepare_billing_renewal'))return {rows:[{value:null}]};
  throw Error('unexpected query');
 }};
 const config={enabled:true,merchantLogin:'StaySee_AI',password1:'fictional-payment-password'};
 const noNetwork=async()=>{throw Error('must not dispatch without prepared order');};
 assert.equal(await dispatchBillingRenewal(session,id,config,noNetwork),'missing_email');
 assert.equal(await dispatchBillingRenewal(session,id,config,noNetwork,true),'nothing_due');
});
test('test subscription accepts exact kopecks, never loose fractional money, while ordinary contract remains strict',()=>{
 const s={id,planId:'basic',autoRenew:true,status:'active',accessUntil:'2099-01-01T00:00:00Z',nextChargeAt:'2098-12-01T00:00:00Z',nextAmountRub:24.9,pendingSubscriptions:[],testRenewalMinutes:10};
 assert.equal(parseSubscription(s)?.nextAmountRub,24.9);assert.throws(()=>parseSubscription({...s,nextAmountRub:24.901}));
 const {testRenewalMinutes,...ordinary}=s;void testRenewalMinutes;assert.throws(()=>parseSubscription(ordinary));
});
test('only an explicitly enabled wallet exposes test promo UI capability',()=>{
 const w={enabled:true,code:null,availableKopecks:0,pendingKopecks:0,reservedKopecks:0,invitationCount:0,welcomeEligible:false};
 assert.equal(parseReferralWallet({...w,testPromoAvailable:true}).testPromoAvailable,true);assert.throws(()=>parseReferralWallet({...w,testPromoAvailable:'yes'}));
});
test('promo quote transport sends code and verified owner only, never client-supplied amount or percent',async()=>{
 let body:Record<string,unknown>={};
 const api=createReferralApi({baseUrl:'https://example.invalid/supabase',anonKey:'public',userId:id,session:async()=>({userId:id,token:'fictional'}),fetch:async(_url,init)=>{body=JSON.parse(String(init?.body));return Response.json(q);}});
 await api.quote({productId:'basic',addVoice:false},false,new AbortController().signal,'FICTIONAL-TEST99');
 assert.equal(body.promoCode,'FICTIONAL-TEST99');assert.equal('userId'in body,false);assert.equal('payableKopecks'in body,false);assert.equal('percent'in body,false);
});
test('edge validates promo shape and refuses added owner, amount or bonus selection',async()=>{
 let calls=0;
 const handler=createReferralHttp({enabled:true,authenticate:async()=>({id,token:'fictional'}),operate:async(user,_action,params)=>{calls++;assert.equal(user.id,id);assert.equal(params.promoCode,'FICTIONAL-TEST99');return q;}});
 const body={action:'quote',productId:'basic',addVoice:false,useBonuses:false,promoCode:'FICTIONAL-TEST99'};
 const req=(b:unknown)=>new Request('https://app.stayseeai.online/',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(b)});
 assert.equal((await handler(req(body))).status,200);
 for(const patch of [{userId:id},{amount:1},{percent:99},{useBonuses:true},{addVoice:true}])assert.equal((await handler(req({...body,...patch}))).status,400);
 assert.equal(calls,1);
});
