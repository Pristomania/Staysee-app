import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {readFileSync} from 'node:fs';
import {ThemeProvider} from '../src/context/ThemeContext';
import {SubscriptionCheckoutCard} from '../src/components/payments/SubscriptionApprovalCards';

function render(planId:'basic'|'premium'){
 const original=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
 Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:()=>null}});
 try{return renderToStaticMarkup(React.createElement(ThemeProvider,{children:React.createElement(SubscriptionCheckoutCard,{planId,onConfirm:async()=>{throw Error('SSR must not confirm');}})}));}
 finally{if(original)Object.defineProperty(globalThis,'localStorage',original);else Reflect.deleteProperty(globalThis,'localStorage');}
}
test('checkout shows canonical beta discount, ordinary price and current first/recurring price',()=>{
 for(const [id,ordinary,current] of [['basic','3 550','2 490'],['premium','6 990','4 900']] as const){
  const html=render(id);assert.match(html,/−30% на время беты/);assert.ok(html.includes(ordinary),'ordinary price visible');assert.ok(html.includes(current));assert.match(html,/<s[ >]/,'ordinary price crossed out');
 }
});
test('subscription checkout has only the recurring consent, no voice upsell',()=>{
 const html=render('basic');assert.equal((html.match(/type="checkbox"/g)??[]).length,1);assert.doesNotMatch(html,/Добавить|390 ₽|Разово, только к первому/);
 const source=readFileSync(new URL('../src/components/payments/SubscriptionApprovalCards.tsx',import.meta.url),'utf8');assert.match(source,/addVoice:false/,'new checkout always sends no voice add-on');
});
test('voice is a separate one-time purchase, not an add-on in the subscription checkout',()=>{
 const source=readFileSync(new URL('../src/components/screens/TariffsScreen.tsx',import.meta.url),'utf8');
 assert.match(source,/data-pack-voice/);assert.match(source,/setProduct\('voice60'\)/);assert.match(source,/<UsageSummary/);assert.match(readFileSync(new URL('../src/components/UsageSummary.tsx',import.meta.url),'utf8'),/<VoiceMinutesLine/);
 assert.doesNotMatch(render('basic'),/Добавить|390 ₽|Разово, только к первому/);
});
test('checkout keeps essential recurring consent but removes technical and alarming duplicate explanations',()=>{
 const html=render('basic');
 assert.doesNotMatch(html,/сообщения закончатся|Изменение цены|реализаци|Полный расчёт|Возврат первой оплаты|После его окончания цены/);
 assert.match(html,/Дата и время следующего списания/);assert.match(html,/в любой момент отменить подписку в личном кабинете/);assert.match(html,/Оплаченный доступ сохранится до конца периода/);
 assert.match(html,/Даю согласие на автоматические списания/);assert.match(html,/Принимаю условия оферты/);assert.match(html,/30/);
});
test('checkout volume includes the plan voice allowance without files or pictures',()=>{
 assert.match(render('basic'),/300 сообщений · 100 минут голоса/);
 assert.match(render('premium'),/700 сообщений · 240 минут голоса/);
 assert.doesNotMatch(render('basic'),/картинок|изображений|документов|файлов/);
});
test('checkout groups term and allowances and shows the regular price without a repeated after-beta line',()=>{
 const html=render('basic');assert.match(html,/30 дней · 300 сообщений · 100 минут голоса/);assert.doesNotMatch(html,/После беты:/);assert.equal((html.match(/3\u00a0550/g)??[]).length,1);
});
