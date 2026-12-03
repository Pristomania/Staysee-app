import test from 'node:test';
import assert from 'node:assert/strict';
import * as cards from '../src/components/payments/SubscriptionApprovalCards';
test('historical cancelled subscription never promises absence of all future charges while another pending renews',()=>{
 assert.ok(cards.subscriptionRenewalCopy,'missing aggregate-aware copy');
 const copy=cards.subscriptionRenewalCopy(true,true);
 assert.match(copy.body,/ожидающ/);assert.doesNotMatch(copy.body,/Следующих автоматических списаний не будет/);
 assert.match(cards.subscriptionRenewalCopy(true,false).body,/Следующих автоматических списаний не будет/);
});
