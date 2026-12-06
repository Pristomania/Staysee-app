import test from'node:test';import assert from'node:assert/strict';
import{createCheckoutExpiryPoller,type CheckoutExpiryBudget}from'../src/lib/checkoutExpiry';
function fixture(expiresAt=1000){
 let now=0,visible=true,refreshes=0,next:{fn:()=>void;at:number}|null=null;
 const budget:CheckoutExpiryBudget=new Map();
 const start=()=>createCheckoutExpiryPoller({orders:[{orderId:'one',expiresAt:new Date(expiresAt).toISOString(),disposition:'resumable'}],budget,
  now:()=>now,isVisible:()=>visible,onRefresh:()=>{refreshes++;},schedule:(fn,delay)=>{assert.equal(next,null,'one timer');next={fn,at:now+delay};return next;},cancel:()=>{next=null;}});
 return{start,budget,get count(){return refreshes;},get at(){return next?.at;},clock:(value:number)=>{now=value;},visible:(value:boolean)=>{visible=value;},fire:()=>{assert.ok(next);const {fn,at}=next;next=null;now=at;fn();}};
}
test('checkout expiry refresh begins at saved deadline, never submits or refreshes before it',()=>{
 const f=fixture();const p=f.start();p.start();assert.equal(f.count,0);assert.equal(f.at,1000);f.fire();assert.equal(f.count,1);p.dispose();assert.equal(f.at,undefined);
});
test('expiry refresh budget and spacing survive remount and stop after six reads',()=>{
 const f=fixture();let p=f.start();p.start();for(let i=0;i<6;i++){
  const at=f.at;assert.ok(at!==undefined);if(i>0)assert.ok(at>=1000+i*15000);
  f.fire();p.dispose();p=f.start();p.start();
 }
 assert.equal(f.count,6);assert.equal(f.at,undefined);p.dispose();
});
test('hidden and disposed expiry checkers leave no timer; visibility return schedules overdue read',()=>{
 const f=fixture();const p=f.start();f.visible(false);p.start();assert.equal(f.at,undefined);
 f.clock(3000);f.visible(true);p.visibilityChanged();assert.equal(f.at,3000);p.dispose();assert.equal(f.at,undefined);p.visibilityChanged();assert.equal(f.at,undefined);
});
test('one expiry read waits for owner refresh/remount rather than overlapping in-flight work',()=>{
 const f=fixture();const p=f.start();p.start();f.fire();assert.equal(f.count,1);
 f.clock(20000);p.start();p.visibilityChanged();assert.equal(f.at,undefined);assert.equal(f.count,1);p.dispose();
});

test('expiry refresh leaves a read at two-minute provider grace rather than spending all reads before it',()=>{
 const f=fixture();let p=f.start();p.start();f.fire();p.dispose();
 p=f.start();p.start();assert.equal(f.at,121000);f.fire();assert.equal(f.count,2);p.dispose();
 p=f.start();p.start();assert.equal(f.at,181000);p.dispose();
});
