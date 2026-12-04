import test from 'node:test';import assert from 'node:assert/strict';
import {createBillingHttp} from './robokassaBillingHttp.ts';
import {billingNotificationText} from './robokassaBillingMail.ts';
const uid='11111111-1111-4111-8111-111111111111',oid='22222222-2222-4222-8222-222222222222';
const req=(body:unknown)=>new Request('https://api.example.invalid/checkout',{method:'POST',headers:{origin:'https://app.stayseeai.online','content-type':'application/json'},body:JSON.stringify(body)});
const config={enabled:true,merchantLogin:'StaySee_AI',password1:'fixture-one',password2:'fixture-two',resultEnabled:true};
test('authenticated recovery lists own orders and signs the existing saved snapshot without calling create or cancel',async()=>{
 const name='Saved plan',receipt=JSON.stringify({sno:'usn_income',items:[{name,quantity:1,sum:2365.5,payment_method:'full_payment',payment_object:'service',tax:'none'}]});
 const snapshot={id:oid,invoice_id:2000000000000,merchant_login:'StaySee_AI',mode:'live',status:'pending',phase:'initial',product_id:'basic',product_name:name,amount_kopecks:236550,base_amount_kopecks:236550,voice_amount_kopecks:0,add_voice:false,receipt_json:receipt,expires_at:'2099-12-01T00:00:00Z'};
 const order={orderId:oid,disposition:'resumable'};const seen:unknown[]=[];
 const h=createBillingHttp({config,authenticate:async()=>({id:uid,email:'fixture@example.invalid'}),create:async()=>{throw Error('must_not_create');},manage:async()=>{throw Error('must_not_cancel');},recovery:async(user,id,resume)=>{seen.push([user,id,resume]);return resume?{order,snapshot}:[order];}},'subscription');
 const list=await h(req({operation:'list-checkouts'}));assert.equal(list.status,200);assert.deepEqual(await list.json(),{orders:[order]});
 const result=await h(req({operation:'resume-checkout',orderId:oid}));assert.equal(result.status,200);const body=await result.json();
 assert.equal(body.checkout.fields.InvoiceID,'2000000000000');assert.equal(body.checkout.fields.OutSum,'2365.50');assert.equal(body.checkout.fields.Receipt,encodeURIComponent(receipt));assert.equal(body.checkout.fields.SuccessUrl2,'https://app.stayseeai.online/');
 assert.deepEqual(seen,[[uid,null,false],[uid,oid,true]]);
});
test('reminder has only a safe cabinet link/order reference and no instruction to pay twice',()=>{
 const text=billingNotificationText({event:'checkout_reminder',order_id:oid,content:'PRIVATE_CHAT',email:'private@example.invalid'});
 assert.match(text,new RegExp('https://app\\.stayseeai\\.online/\\?billing_order='+oid));
 assert.match(text,/Если деньги.*списаны/);assert.doesNotMatch(text,/PRIVATE_CHAT|private@example/);
 assert.throws(()=>billingNotificationText({event:'checkout_reminder',order_id:'../../SECRET'}));
});
