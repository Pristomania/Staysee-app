import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {ThemeProvider} from '../src/context/ThemeContext';
import {SubscriptionManageCard,subscriptionRenewalCopy} from '../src/components/payments/SubscriptionApprovalCards';
(globalThis as unknown as {React:typeof React}).React=React;

const end='2026-12-04T05:36:32.338308Z',future='2099-12-31T12:00:00Z';
const base={id:'11111111-1111-4111-8111-111111111111',planId:'basic' as const,autoRenew:false,accessUntil:end,nextChargeAt:null,nextAmountRub:2490,status:'cancelled' as const};
function render(overrides:Record<string,unknown>={},tier:'free'|'basic'|'premium'|null='free',term:string|null=end,otherAutoRenew=false,theme='deep'){
 const original=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
 Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:(key:string)=>key==='staysee-theme'?theme:null}});
 try{return renderToStaticMarkup(React.createElement(ThemeProvider,{children:React.createElement(SubscriptionManageCard,{subscription:{...base,...overrides},currentTier:tier,purchasedAccessUntil:term,otherAutoRenew,onRenew:()=>{throw Error('SSR must never start renewal');},onDisable:async()=>{throw Error('SSR must never cancel');}})}));}
 finally{if(original)Object.defineProperty(globalThis,'localStorage',original);else Reflect.deleteProperty(globalThis,'localStorage');}
}
test('refunded or expired free account never claims the old paid plan still acts',()=>{
 const html=render();assert.doesNotMatch(html,/Доступ оплачен до|Оплаченный тариф действует|Тариф сохранится/);assert.match(html,/>Предыдущий тариф:<\/p>/);assert.match(html,/>Стэйси тебя помнит<\/p>/);assert.match(html,/>Продлить</);assert.doesNotMatch(html,/Срок в записи|Следующих автоматических|Автопродление отключено|Настройки подписки|Условия подписки и возврата/);
});
test('turning off renewal preserves a still-current exact paid period',()=>{
 const html=render({accessUntil:future},'basic',future);assert.match(html,/Доступ оплачен до/);assert.match(html,/Оплаченный тариф действует/);assert.doesNotMatch(html,/доступ.*завершён/);
});
test('failed renewal does not hide a prior paid period still active in verified access',()=>{
 const html=render({status:'failed',accessUntil:future},'basic',future);assert.match(html,/Доступ оплачен до/);assert.match(html,/Автопродление отключено/);
});
test('replaced plan is historical even when its old term still matches or lies in the future',()=>{
 const html=render({status:'replaced',accessUntil:future},'basic',future);assert.doesNotMatch(html,/Доступ оплачен до|Оплаченный тариф действует/);assert.match(html,/Предыдущий тариф/);
});
test('unverified access and manual or different paid grants cannot activate a historical subscription card',()=>{
 for(const [tier,term] of [[null,null],['basic',null],['premium',future],['basic','2099-12-30T12:00:00Z']] as const){
  assert.doesNotMatch(render({accessUntil:future},tier,term),/Доступ оплачен до|Оплаченный тариф действует/);
  if(tier==='basic')assert.doesNotMatch(render({accessUntil:future},tier,term),/доступ.*завершён/,'unmatched manual/other grant is not proof this subscription ended');
 }
});
test('pending and failed unconfirmed purchases never claim paid access',()=>{
 const pending=render({status:'pending',accessUntil:null,autoRenew:true,nextChargeAt:null},'free',null);
 assert.match(pending,/Ожидает подтверждения оплаты/);assert.doesNotMatch(pending,/Доступ оплачен до|Оплаченный тариф действует/);
 const failed=render({status:'failed',accessUntil:null},'free',null);assert.match(failed,/Не удалось завершить/);assert.doesNotMatch(failed,/Доступ оплачен до/);
});
test('expired active subscription keeps its cancellation control but no longer promises paid access',()=>{
 const html=render({status:'active',autoRenew:true,nextChargeAt:end});assert.match(html,/Отключить автопродление/);assert.match(html,/Автопродление включено/);assert.doesNotMatch(html,/Доступ оплачен до|Следующее списание:/);
});
test('ended renewal copy promises no future grant; other pending renewal never promises no charges',()=>{
 assert.doesNotMatch(subscriptionRenewalCopy(true,false,false).body,/тариф действует|сохранится/);
 assert.doesNotMatch(subscriptionRenewalCopy(true,true,false).body,/списаний не будет|тариф действует/);
});

test('compact history never offers an ineligible downgrade or a second checkout while auto-renewal is live',()=>{
 assert.doesNotMatch(render({status:'replaced',accessUntil:future},'premium',future),/>Продлить</);
 const live=render({status:'active',autoRenew:true,nextChargeAt:end});assert.match(live,/Отключить автопродление/);assert.doesNotMatch(live,/>Продлить</);
 assert.doesNotMatch(render({},'free',end,true),/>Продлить</,'do not compete with another pending automatic subscription');
});

test('active access management no longer duplicates the terms link kept under the current tariff',()=>{
 assert.doesNotMatch(render({accessUntil:future},'basic',future),/Условия подписки и возврата/);
});

test('renew action text remains readable on the light theme background',()=>{
 const html=render({},'free',end,false,'light'),button=html.match(/<button[^>]*class="([^"]*)"[^>]*>Продлить<\/button>/);assert.ok(button);
 const color=button[1].match(/text-\[#([a-f0-9]{6})\]/i);assert.ok(color,'explicit theme text color');
 const luminance=(hex:string)=>{const v=[0,2,4].map(i=>parseInt(hex.slice(i,i+2),16)/255).map(v=>v<=0.04045?v/12.92:((v+0.055)/1.055)**2.4);return v[0]*0.2126+v[1]*0.7152+v[2]*0.0722;};
 const a=luminance(color[1]),b=luminance('f7f4ef');assert.ok((Math.max(a,b)+0.05)/(Math.min(a,b)+0.05)>=4.5,'renew text requires normal-text contrast');
});
