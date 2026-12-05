import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {readFileSync} from 'node:fs';
import {ThemeProvider} from '../src/context/ThemeContext';
import {PendingCheckoutCard} from '../src/components/payments/PendingBillingOrders';
import type {RecoveryOrder} from '../src/lib/billingRecovery';
(globalThis as unknown as {React:typeof React}).React=React;
// Owner's decision of 05.12.2026: the "check payment" button on the unfinished-purchase card only re-read our own record, it could not learn about a payment
// the provider had not confirmed. The card now offers "continue payment" or, for a payment that is already taken, a plain line with the support address.
const ORDER_ID='71020915-8e2e-4b98-b019-f899808dfd9b';
const order=(disposition:RecoveryOrder['disposition']):RecoveryOrder=>({orderId:ORDER_ID,productId:'voice60',productName:'StaySee AI: 60 минут голоса',amountKopecks:9900,invoiceId:'1234567',expiresAt:'2026-12-05T05:16:29.000Z',addVoice:false,disposition});
function render(disposition:RecoveryOrder['disposition']){
 const original=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
 Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:()=>null}});
 try{return renderToStaticMarkup(React.createElement(ThemeProvider,{children:React.createElement(PendingCheckoutCard,{order:order(disposition),busy:false,enabled:true,onResume:()=>{}})}));}
 finally{if(original)Object.defineProperty(globalThis,'localStorage',original);else Reflect.deleteProperty(globalThis,'localStorage');}
}
const SUPPORT_LINK=/<a [^>]*href="(mailto:staysee_ai@mail\.ru\?subject=[^"]*)"[^>]*>staysee_ai@mail\.ru<\/a>/;
test('a resumable card offers to continue the payment and nothing to "check"',()=>{
 const html=render('resumable');
 assert.match(html,/>Продолжить оплату<\/button>/);
 assert.doesNotMatch(html,/Проверить оплату/);
 assert.equal((html.match(/<button/g)??[]).length,1,'the continue button is the only button on the card');
});
test('a resumable card tells a person whose money was taken to write to support and shows the address',()=>{
 const html=render('resumable');
 assert.match(html,/Деньги списались, а доступа нет\? Напишите в поддержку:/);
 assert.match(html,/Повторно платить не нужно/);
 const link=html.match(SUPPORT_LINK);assert.ok(link,'the visible address is a mail link');
 assert.match(decodeURIComponent(link[1]),new RegExp(ORDER_ID),'the letter already carries the order number');
});
for(const disposition of ['checking','paid_unfulfilled'] as const){
 test(`a ${disposition} card has no buttons, only the support line`,()=>{
  const html=render(disposition);
  assert.doesNotMatch(html,/<button/);
  assert.doesNotMatch(html,/Проверить оплату/);
  assert.match(html,/href="mailto:staysee_ai@mail\.ru\?subject=/);
 });
}
test('the check-payment button is gone from the card code and stays only as the retry after a failed load',()=>{
 const source=readFileSync(new URL('../src/components/payments/PendingBillingOrders.tsx',import.meta.url),'utf8');
 assert.doesNotMatch(source,/onCheck/);
 assert.equal((source.match(/Проверить оплату/g)??[]).length,1);
});
