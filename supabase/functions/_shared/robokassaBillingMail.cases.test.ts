import test from 'node:test';import assert from 'node:assert/strict';import{existsSync}from'node:fs';
const path=new URL('./robokassaBillingMail.ts',import.meta.url),lib=existsSync(path)?await import(path.href):null;

test('renewal reminder names the selected net debit, never the gross price as the amount to be charged',()=>{
 const text=lib.billingNotificationText({event:'renewal_reminder',amount_kopecks:249000,referral_bonus_kopecks:74700,target_due_at:'2026-12-03T21:00:00Z'});
 assert.match(text,/1743\.00/);assert.match(text,/747\.00/);
 assert.throws(()=>lib.billingNotificationText({event:'renewal_reminder',amount_kopecks:249000,referral_bonus_kopecks:100000,target_due_at:'2026-12-03T21:00:00Z'}));
});
test('renewal reminder names amount and Moscow due date without exposing unrelated stored fields',()=>{
 assert.ok(lib,'missing independently verifiable billing notice');const text=lib.billingNotificationText({event:'renewal_reminder',amount_kopecks:249000,target_due_at:'2026-12-03T21:00:00Z',content:'PRIVATE_CHAT',email:'private@example.invalid'});
 assert.match(text,/2490\.00/);assert.match(text,/04\.12\.2026/);assert.match(text,/00:00/);assert.match(text,/Москве/);assert.doesNotMatch(text,/PRIVATE_CHAT|private@example/);
});
test('failed renewal never promises access or an automatic retry and price change waits ten days',()=>{
 assert.ok(lib);const failed=lib.billingNotificationText({event:'renewal_failed'});assert.match(failed,/Новый период не включён/);assert.match(failed,/повторного автосписания.*не будет/);
 const price=lib.billingNotificationText({event:'price_change',amount_kopecks:490000});assert.match(price,/4900\.00/);assert.match(price,/не ранее чем через 10 дней/);
});
test('invalid monetary notices are not sent as zero-value or unknown default reminders',()=>{
 assert.ok(lib);for(const row of [{event:'unknown'},{event:'price_change',amount_kopecks:NaN},{event:'renewal_reminder',amount_kopecks:249000,target_due_at:'bad'}])assert.throws(()=>lib.billingNotificationText(row));
 assert.doesNotMatch(lib.billingNotificationText({event:'paid_unfulfilled',order_id:'postgres://SECRET'}),/SECRET/);
});
test('real PostgreSQL Date values produce the same Moscow time as JSON timestamps',()=>{
 assert.ok(lib);const row={event:'renewal_reminder',amount_kopecks:249000,target_due_at:new Date('2026-12-03T21:00:00Z')};assert.equal(lib.billingNotificationText(row),lib.billingNotificationText({...row,target_due_at:'2026-12-03T21:00:00Z'}));
});
