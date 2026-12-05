import assert from 'node:assert/strict';
import {test} from 'node:test';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {ThemeProvider} from '../src/context/ThemeContext';
import {SubscriptionCheckoutCard,SubscriptionManageCard} from '../src/components/payments/SubscriptionApprovalCards';
function render(child:React.ReactNode){
 const original=Object.getOwnPropertyDescriptor(globalThis,'localStorage');Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:()=>null}});
 const originalReact=Object.getOwnPropertyDescriptor(globalThis,'React');Object.defineProperty(globalThis,'React',{configurable:true,value:React});
 try{return renderToStaticMarkup(React.createElement(ThemeProvider,{children:child}));}
 finally{if(original)Object.defineProperty(globalThis,'localStorage',original);else Reflect.deleteProperty(globalThis,'localStorage');if(originalReact)Object.defineProperty(globalThis,'React',originalReact);else Reflect.deleteProperty(globalThis,'React');}
}
test('test checkout states exactly one early discounted debit rather than ordinary monthly full-price renewal',()=>{
 const html=render(React.createElement(SubscriptionCheckoutCard,{planId:'basic',paymentEnabled:true,onConfirm:async()=>{},payableKopecks:2490,originalKopecks:249000,testPromo:{recurringText:'Разрешаю одно списание 24,90 ₽ через 10 минут.',renewalMinutes:10,renewalPriceKopecks:2490}}));
 assert.match(html,/Одно тестовое списание/);assert.match(html,/24,90/);assert.match(html,/через 10 минут/);
 assert.doesNotMatch(html,/Далее, каждые|Даю согласие на автоматические списания: 2|Затем — каждые 30/);
 assert.match(html,/<input[^>]*type="checkbox"/);assert.match(html,/<button[^>]*disabled=""/,'first payment still requires the user checkbox');
});
test('management presents test renewal price in kopecks, never a misleading full-price schedule or generic subscription error',()=>{
 const html=render(React.createElement(SubscriptionManageCard,{subscription:{id:'fixture',planId:'basic',autoRenew:true,status:'active',accessUntil:'2099-12-01T00:00:00Z',nextChargeAt:'2099-11-01T00:00:00Z',nextAmountRub:24.9,testRenewalMinutes:10},currentTier:'basic',purchasedAccessUntil:'2099-12-01T00:00:00Z',onDisable:async()=>true}));
 assert.match(html,/24,90/);assert.doesNotMatch(html,/Не удалось подтвердить состояние подписки|Затем — каждые 30 дней/);
 assert.match(html,/единственной попытки/);
});
