import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {readFileSync} from 'node:fs';
import {ThemeProvider} from '../src/context/ThemeContext';
import {BillingPackCard} from '../src/components/payments/BillingPackCard';
(globalThis as unknown as {React:typeof React}).React=React;
// Owner's report of 05.12.2026 (Android app): the regular price on the cards of the extra packs was crossed out in white, the subscription card in gold.
// The plain browser strike-through takes the colour of the text, so every card now uses one hand-drawn gold line (StruckPrice).
const GOLD='stroke="#c9a96e"';
function render(element:React.ReactElement,theme:'deep'|'light'='deep'){
 const original=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
 Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:(key:string)=>key==='staysee-theme'?theme:null}});
 try{return renderToStaticMarkup(React.createElement(ThemeProvider,{children:element}));}
 finally{if(original)Object.defineProperty(globalThis,'localStorage',original);else Reflect.deleteProperty(globalThis,'localStorage');}
}
const card=(productId:'pack100'|'voice60',payable?:number,original?:number)=>render(React.createElement(BillingPackCard,{productId,enabled:true,onConfirm:async()=>{},payableKopecks:payable,originalKopecks:original}));
for(const productId of ['pack100','voice60'] as const){
 test(`the regular price on the ${productId} card is crossed out by a gold line`,()=>{
  const html=card(productId,9900,990000);
  const struck=html.match(/<s data-regular-price[^>]*>.*?<\/s>/s)?.[0];assert.ok(struck,'a crossed-out regular price is shown');
  assert.match(struck,/9[\s  ]?900[\s  ]*₽/,'the struck price is the regular one (9 900 ₽), not the discounted one');
  assert.ok(struck.includes(GOLD),'the line is gold');
  assert.match(struck,/text-decoration:none/,'the browser strike-through (the colour of the text) is switched off');
  assert.ok(struck.includes('data-regular-price'));
 });
 test(`no regular price is shown on the ${productId} card without a discount`,()=>{
  assert.doesNotMatch(card(productId),/data-regular-price/);
  assert.doesNotMatch(card(productId,9900,9900),/data-regular-price/);
 });
}
test('the gold line stays visible in the light theme as well',()=>{
 const html=render(React.createElement(BillingPackCard,{productId:'pack100',enabled:true,onConfirm:async()=>{},payableKopecks:9900,originalKopecks:990000}),'light');
 assert.ok(html.includes(GOLD));
});
test('no payment card crosses a price out with the plain browser strike-through any more',()=>{
 for(const name of ['BillingPackCard','SubscriptionApprovalCards']){
  const source=readFileSync(new URL(`../src/components/payments/${name}.tsx`,import.meta.url),'utf8');
  assert.doesNotMatch(source,/<s[ >]|<del[ >]|line-through/,`${name} uses its own strike-through`);
  assert.match(source,/<StruckPrice>/,`${name} uses the shared gold line`);
 }
});
