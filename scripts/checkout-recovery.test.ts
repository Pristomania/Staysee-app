import test from 'node:test';import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
const path=new URL('../src/lib/billingRecovery.ts',import.meta.url),lib=existsSync(path)?await import(path.href):null;
const uid='11111111-1111-4111-8111-111111111111',oid='22222222-2222-4222-8222-222222222222';
const order={orderId:oid,productId:'basic',productName:'Saved plan',amountKopecks:236550,invoiceId:'2000000000000',expiresAt:'2099-12-01T00:00:00Z',addVoice:false,disposition:'resumable'};
function value(){const receipt=JSON.stringify({sno:'usn_income',items:[{name:'Saved plan',quantity:1,sum:2365.5,payment_method:'full_payment',payment_object:'service',tax:'none'}]});return {order:{...order},checkout:{action:'https://auth.robokassa.ru/Merchant/Index.aspx',method:'POST',fields:{MerchantLogin:'StaySee_AI',InvoiceID:'2000000000000',OutSum:'2365.50',Description:'Saved plan',Receipt:encodeURIComponent(receipt),Email:'fictional@example.invalid',Culture:'ru',Encoding:'utf-8',Shp_mode:'live',Shp_shop:'StaySee_AI',SignatureValue:'a'.repeat(64),ExpirationDate:'2099-12-01T00:00:00.000Z',Recurring:'true',SuccessUrl2:'https://app.stayseeai.online/',SuccessUrl2Method:'GET',FailUrl2:'https://app.stayseeai.online/',FailUrl2Method:'GET'}}};}
test('recovered checkout retains saved discounted amount independently of current catalog',()=>{
 assert.ok(lib);const parsed=lib.parseRecoveredCheckout(value());assert.equal(parsed.checkout.fields.OutSum,'2365.50');assert.equal(parsed.order.orderId,oid);
 for(const change of [{OutSum:'2490.00'},{InvoiceID:'2000000000001'},{IsTest:'1'},{PreviousInvoiceID:'123'},{SuccessUrl2:'https://evil.invalid/'},{Receipt:'%bad'}]){
  const raw=value();Object.assign(raw.checkout.fields,change);assert.throws(()=>lib.parseRecoveredCheckout(raw));
 }
 const closed=value();closed.order.disposition='checking';assert.throws(()=>lib.parseRecoveredCheckout(closed));
});
test('support link is immediate, carries only validated order reference and has no arbitrary mail recipient',()=>{
 assert.ok(lib);assert.match(lib.CHECKOUT_CHECKING_TEXT,/20 минут/);assert.match(lib.CHECKOUT_CHECKING_TEXT,/не оплачивайте повторно/);
 const link=lib.billingSupportHref(oid);assert.ok(link.startsWith('mailto:staysee_ai@mail.ru?subject='));assert.match(decodeURIComponent(link),new RegExp(oid));
 assert.ok(!decodeURIComponent(lib.billingSupportHref('x\r\nBcc:evil@example.invalid')).includes('evil'));
});
test('minimal return reference is owner-scoped; deep link only opens tariffs and never proves payment',()=>{
 assert.ok(lib);const data=new Map<string,string>();const storage={getItem:(k:string)=>data.get(k)??null,setItem:(k:string,v:string)=>data.set(k,v),removeItem:(k:string)=>data.delete(k)};
 lib.saveRecoveryReference(storage,uid,order);assert.equal(lib.readRecoveryReference(storage,uid)?.orderId,oid);assert.equal(lib.readRecoveryReference(storage,oid),null);
 assert.equal(lib.recoveryLinkOrder('?billing_order='+oid),oid);assert.equal(lib.recoveryLinkOrder('?billing_order='+oid+'&billing_order='+uid),null);
 assert.equal(lib.recoveryLinkOrder('?billing_order=javascript:alert(1)'),null);
});
