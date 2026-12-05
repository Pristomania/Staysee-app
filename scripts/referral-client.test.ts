import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createReferralApi,parseReferralQuote} from '../src/lib/referralClient';
import {validBillingCart,validateBillingCheckout,createBillingApi,BillingPrecreationError} from '../src/lib/billingClient';
import {BillingAttemptController} from '../src/lib/billingAttempt';
const id='11111111-1111-4111-8111-111111111111',order='22222222-2222-4222-8222-222222222222';
const quote={id,productId:'basic' as const,addVoice:false,grossKopecks:249000,welcomeDiscountKopecks:12450,bonusDiscountKopecks:0,payableKopecks:236550,expiresAt:'2099-12-01T00:00:00Z',renewalPriceKopecks:249000};
const cart={productId:'basic' as const,addVoice:false,offerHash:'a'.repeat(64),recurringText:'consent',fiscalText:'fiscal',referral:{quote,useBonuses:false}};

test('rules metadata stays in the saved cart and is validated as an exact pair',()=>{
 const next={...cart,referral:{...cart.referral,rules:{version:'1.2',sha256:'e'.repeat(64)}}};
 assert.equal(validBillingCart(next),true);
 assert.equal(validBillingCart(cart),true,'old immutable attempts still parse');
 for(const rules of [{version:'1.2'},{sha256:'e'.repeat(64)},{version:'1.2',sha256:'bad'},{version:'1.2',sha256:'e'.repeat(64),accepted:true}])assert.equal(validBillingCart({...next,referral:{...next.referral,rules}}),false);
});

test('checkout sends the saved rules snapshot, never a new inferred consent, and readiness rejection is precreation',async()=>{
 let sent:Record<string,unknown>={};
 const next={...cart,referral:{...cart.referral,rules:{version:'1.2',sha256:'e'.repeat(64)}}};
 const api=createBillingApi({baseUrl:'https://example.invalid/supabase',anonKey:'public',userId:id,session:async()=>({userId:id,token:'fictional'}),enabled:true,fetch:async(_url,init)=>{sent=JSON.parse(String(init?.body));return Response.json({error:'referral_rules_not_ready'},{status:409});}});
 await assert.rejects(api.create(next,order,new AbortController().signal),e=>e instanceof BillingPrecreationError);
 assert.equal(sent.referralRulesVersion,'1.2');assert.equal(sent.referralRulesHash,'e'.repeat(64));
 assert.equal('accepted' in sent,false);assert.equal('userId' in sent,false);
});
test('known expired quote before order creation clears only that uncreated attempt for a fresh quote',async()=>{
 const api=createBillingApi({baseUrl:'https://example.invalid/supabase',anonKey:'public',userId:id,session:async()=>({userId:id,token:'fictional'}),enabled:true,fetch:async()=>Response.json({error:'referral_quote_invalid'},{status:409})});
 await assert.rejects(api.create(cart,order,new AbortController().signal),e=>e instanceof BillingPrecreationError);
 const m=new Map<string,string>(),storage={getItem:(k:string)=>m.get(k)??null,setItem:(k:string,v:string)=>{m.set(k,v);},removeItem:(k:string)=>{m.delete(k);}};
 const controller=new BillingAttemptController(id,{create:api.create,status:async()=>{throw Error('must not poll uncreated order');}},storage,()=>order,true);
 await controller.init();await controller.start(cart);assert.equal(controller.state.phase,'ready');assert.equal(controller.state.attempt,undefined);assert.equal(m.size,0);controller.dispose();
});
function form(){return {action:'https://auth.robokassa.ru/Merchant/Index.aspx',method:'POST',fields:{MerchantLogin:'StaySee_AI',InvoiceID:'2000000000001',OutSum:'2365.50',Description:'StaySee basic',Receipt:encodeURIComponent(JSON.stringify({sno:'usn_income',items:[{name:'StaySee basic',quantity:1,sum:2365.5,payment_method:'full_payment',payment_object:'service',tax:'none'}]})),Email:'fictional@example.invalid',Culture:'ru',Encoding:'utf-8',Shp_mode:'live',Shp_shop:'StaySee_AI',SignatureValue:'b'.repeat(64),ExpirationDate:'2099-12-01T00:00:00Z',Recurring:'true'}};}
test('discounted checkout requires the exact validated quote, not an arbitrary cheaper amount',()=>{
 assert.equal(validBillingCart(cart),true);assert.equal(validateBillingCheckout(form(),cart).fields.OutSum,'2365.50');
 assert.throws(()=>validateBillingCheckout({...form(),fields:{...form().fields,OutSum:'1.00'}},cart));
 for(const patch of [{payableKopecks:1},{bonusDiscountKopecks:100000},{grossKopecks:1.5},{welcomeDiscountKopecks:12449}])assert.throws(()=>parseReferralQuote({...quote,...patch}));
 assert.equal(validBillingCart({...cart,referral:{quote:{...quote,productId:'premium'},useBonuses:false}}),false);
});
test('version2 creates only the frozen quote and checks returned snapshot',async()=>{
 let header:string|null=null;let sent:Record<string,unknown>={};
 const api=createBillingApi({baseUrl:'https://example.invalid/supabase',anonKey:'public',userId:id,session:async()=>({userId:id,token:'fictional'}),enabled:true,fetch:async(_url,init)=>{header=new Headers(init?.headers).get('x-staysee-billing-version');sent=JSON.parse(String(init?.body));return Response.json({orderId:order,checkout:form(),pricing:quote});}});
 const created=await api.create(cart,order,new AbortController().signal);assert.equal(created.orderId,order);assert.equal(header,'2');assert.equal(sent.quoteId,id);assert.equal('payableKopecks' in sent,false);assert.equal('referral' in sent,false);
});
test('referral writes never replay when the session changes',async()=>{
 let count=0,sessions=0;const api=createReferralApi({baseUrl:'https://example.invalid/supabase',anonKey:'public',userId:id,session:async()=>({userId:++sessions===1?id:order,token:'fictional'}),fetch:async()=>{count++;return Response.json({claimed:true,duplicate:false});}});
 await assert.rejects(api.claim('a'.repeat(32),new AbortController().signal),/session_changed/);assert.equal(count,1);
});
