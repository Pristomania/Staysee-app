import assert from 'node:assert/strict';import test from 'node:test';
import {recurringDatabase,uid,scalar} from './lib/recurring-billing-test-db.mjs';
import {createBillingHttp} from '../supabase/functions/_shared/robokassaBillingHttp.ts';
test('authenticated HTTP checkout through real SQL returns signed two-line form without granting access',async()=>{
 const db=await recurringDatabase();try{
  const recurringText=await scalar(db,"select billing_recurring_consent(249000,'Стэйси тебя помнит') as value"),fiscalText=await scalar(db,'select fiscal_text as value from billing_terms_versions limit 1');
  const handler=createBillingHttp({config:{enabled:true,merchantLogin:'StaySee_AI',password1:'fixture-one',password2:'fixture-two',resultEnabled:true},authenticate:async()=>({id:uid,email:'fictional@example.invalid'}),
   create:async(userId,body)=>scalar(db,'select create_billing_checkout($1,$2,$3,$4,$5,$6,$7,$8) as value',[userId,body.productId,body.idempotencyKey,'StaySee_AI',body.addVoice,body.offerHash,body.recurringText,body.fiscalText]),manage:async()=>null},'create');
  const body={productId:'basic',idempotencyKey:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',addVoice:true,offerHash:'29d9b30f3a8579adc85c540098e5b1a88d9e371adbe569de2944f920dcc33efe',recurringText,fiscalText};
  const request=()=>new Request('https://api.example.invalid/create',{method:'POST',headers:{origin:'https://app.stayseeai.online','content-type':'application/json'},body:JSON.stringify(body)});
  const res=await handler(request());assert.equal(res.status,200);const first=await res.json();assert.equal(first.checkout.fields.OutSum,'2880.00');assert.equal(JSON.parse(decodeURIComponent(first.checkout.fields.Receipt)).items.length,2);
  assert.equal((await (await handler(request())).json()).orderId,first.orderId);
  assert.equal(await scalar(db,"select count(*)::int as value from billing_live_orders where status='applied'"),0);
  assert.equal(await scalar(db,'select count(*)::int as value from billing_live_orders'),1);
 }finally{await db.close();}
});
