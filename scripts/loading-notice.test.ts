import assert from 'node:assert/strict';
import {test} from 'node:test';
import React from 'react';
import {renderWithTheme} from './lib/render-themed';
import {ConversationAccessGate} from '../src/components/ConversationAccessGate';
import {PlanVerificationNotice} from '../src/components/PlanVerificationNotice';
import {BillingCheckNotice} from '../src/components/payments/BillingCheckNotice';
(globalThis as unknown as {React:typeof React}).React=React;
const noop=()=>{};
const gates=(failed:boolean)=>[
 React.createElement(ConversationAccessGate,{identityKey:'loading-ui-only',verified:false,planFailed:failed,conversationId:'fictional-room',requirePaid:true,readAccess:async()=>null,onInvalidate:noop,onBack:noop,onPlans:noop,onRetryPlan:noop},React.createElement('p',null,'PRIVATE DATA')),
 React.createElement(PlanVerificationNotice,{failed,onRetry:noop}),
 React.createElement(BillingCheckNotice,{checking:!failed,error:failed,onRetry:noop}),
];
for(const [theme,background] of [['deep','bg-[#0e1117]'],['light','bg-[#f7f4ef]'],['mist','bg-[#1a1e24]']] as const){
 test(`${theme}: ordinary loading is neutral and themed, never a payment/check-access panel`,()=>{
  for(const node of gates(false)){
   const html=renderWithTheme(node,theme);
   assert.ok(html.includes(background),'loading must use current theme background');
   assert.match(html,/role="status"/);
   assert.match(html,/Загружаем/);
   assert.doesNotMatch(html,/PRIVATE DATA|Проверяем|Повторить|Попробовать снова|тариф|оплат/i);
  }
 });
}
test('failed loads offer retry, never protected data or a payment action',()=>{
 for(const node of gates(true)){
  const html=renderWithTheme(node);
  assert.match(html,/Не удалось загрузить/);
  assert.match(html,/>Попробовать снова<\/button>/);
  assert.doesNotMatch(html,/PRIVATE DATA|>Оплатить<|Перейти к оплате|Доступно после оплаты/);
 }
});
