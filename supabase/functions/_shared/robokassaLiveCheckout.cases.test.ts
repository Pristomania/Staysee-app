import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {buildLiveCheckout} from './robokassaLiveCheckout.ts';
const config={enabled:true,merchantLogin:'StaySee_AI',password1:'fixture-password-one'};
const receipt='{"sno":"usn_income","items":[{"name":"StaySee AI: Стэйси тебя помнит, 30 дней","quantity":1,"sum":2490,"payment_method":"full_payment","payment_object":"service","tax":"none"}]}';
const order={id:'11111111-1111-4111-8111-111111111111',invoice_id:2000000000000,merchant_login:'StaySee_AI',mode:'live',product_id:'basic',product_name:'StaySee AI: Стэйси тебя помнит, 30 дней',amount_kopecks:249000,base_amount_kopecks:249000,voice_amount_kopecks:0,status:'pending',phase:'initial',add_voice:false,receipt_json:receipt,expires_at:'2026-12-11T13:00:00Z'};
const now=Date.parse('2026-12-11T12:00:00Z');
test('initial subscription signs saved exact receipt, first invoice and every Shp field',async()=>{
 const form=await buildLiveCheckout(order,config,'person@example.invalid',now);
 assert.equal(form.action,'https://auth.robokassa.ru/Merchant/Index.aspx');assert.equal(form.fields.Recurring,'true');assert.equal(form.fields.PreviousInvoiceID,undefined);
 assert.equal(form.fields.Receipt,encodeURIComponent(receipt));assert.equal(form.fields.InvoiceID,'2000000000000');assert.equal(form.fields.OutSum,'2490.00');
 // Independent literal vector, not another production signer/receipt builder.
 assert.equal(form.fields.SignatureValue,createHash('sha256').update('StaySee_AI:2490.00:2000000000000:'+encodeURIComponent(receipt)+':fixture-password-one:Shp_mode=live:Shp_shop=StaySee_AI').digest('hex'));
 assert.equal(JSON.stringify(form).includes('fixture-password-one'),false);assert.equal(form.fields.IsTest,undefined);
});
test('recurring child uses parent InvoiceID, never renews bundled voice, no Recurring/ExpirationDate',async()=>{
 const f=await buildLiveCheckout({...order,phase:'renewal'},config,'person@example.invalid',now,'1999999999999');
 assert.equal(f.action,'https://auth.robokassa.ru/Merchant/Recurring');assert.equal(f.fields.PreviousInvoiceID,'1999999999999');assert.equal(f.fields.Recurring,undefined);assert.equal(f.fields.ExpirationDate,undefined);
 await assert.rejects(buildLiveCheckout({...order,phase:'renewal',add_voice:true},config,'person@example.invalid',now,'1999999999999'));
});

test('initial checkout signs a fixed return to its approved initiating origin, with no credential in URLs',async()=>{
 for(const origin of ['https://staysee.ru','https://app.stayseeai.online']){
  const form=await buildLiveCheckout(order,{...config,returnOrigin:origin},'person@example.invalid',now);
  assert.equal(form.fields.SuccessUrl2,origin+'/');assert.equal(form.fields.FailUrl2,origin+'/');
  assert.equal(form.fields.SuccessUrl2Method,'GET');assert.equal(form.fields.FailUrl2Method,'GET');
  const destination=origin+'/';
  const vector='StaySee_AI:2490.00:2000000000000:'+encodeURIComponent(receipt)+':'+destination+':GET:'+destination+':GET:fixture-password-one:Shp_mode=live:Shp_shop=StaySee_AI';
  assert.equal(form.fields.SignatureValue,createHash('sha256').update(vector).digest('hex'));
 }
 await assert.rejects(buildLiveCheckout(order,{...config,returnOrigin:'https://unrelated.example.invalid'},'person@example.invalid',now),/invalid_return_origin/);
});

test('checkout signature matches the decoded POST fields, not another encoding of return URLs',async()=>{
 for(const origin of ['https://staysee.ru','https://app.stayseeai.online']){
  const form=await buildLiveCheckout({...order,amount_kopecks:236550,base_amount_kopecks:236550,receipt_json:receipt.replace('2490','2365.5')},{...config,returnOrigin:origin},'person@example.invalid',now);
  // Independent transport boundary: browser form encoding, then HTTP decoding.
  // Receipt is already an encoded field; URLs are raw field values.
  const wire=new URLSearchParams(new URLSearchParams(form.fields).toString());
  const canonical=['MerchantLogin','OutSum','InvoiceID','Receipt','SuccessUrl2','SuccessUrl2Method','FailUrl2','FailUrl2Method'].map(k=>wire.get(k)).concat('fixture-password-one',['Shp_mode','Shp_shop'].map(k=>k+'='+wire.get(k))).join(':');
  assert.equal(wire.get('OutSum'),'2365.50');assert.equal(wire.get('Receipt'),encodeURIComponent(receipt.replace('2490','2365.5')));
  assert.equal(wire.get('SignatureValue'),createHash('sha256').update(canonical).digest('hex'));
 }
});

test('renewal dispatch never acquires browser return fields even when a caller has an origin',async()=>{
 const form=await buildLiveCheckout({...order,phase:'renewal'},{...config,returnOrigin:'https://staysee.ru'},'person@example.invalid',now,'1999999999999');
 assert.equal(form.fields.SuccessUrl2,undefined);assert.equal(form.fields.FailUrl2,undefined);
});
test('pack is one-time and tampering, expired snapshots and test credentials cannot produce a form',async()=>{
 const packReceipt=receipt.replace('2490','990').replace('Стэйси тебя помнит, 30 дней','100 сообщений');
 const f=await buildLiveCheckout({...order,product_id:'pack100',amount_kopecks:99000,base_amount_kopecks:99000,product_name:'StaySee AI: 100 сообщений',receipt_json:packReceipt},config,'person@example.invalid',now);
 assert.equal(f.fields.Recurring,undefined);
 for(const change of [{merchant_login:'StaySeeAI'},{mode:'test'},{amount_kopecks:249001},{status:'applied'},{expires_at:'2026-12-11T11:59:59Z'},{receipt_json:receipt.replace('full_payment','full_prepayment')},{phase:'renewal'}])
  await assert.rejects(buildLiveCheckout({...order,...change},config,'person@example.invalid',now));
 await assert.rejects(buildLiveCheckout(order,{...config,enabled:false},'person@example.invalid',now));
 await assert.rejects(buildLiveCheckout(order,{...config,testPasswords:['fixture-password-one']},'person@example.invalid',now));
 await assert.rejects(buildLiveCheckout(order,config,'x\r\nInjected: yes',now));
});
