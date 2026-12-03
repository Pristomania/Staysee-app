import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
const path=new URL('../src/lib/billingPolling.ts',import.meta.url),lib=existsSync(path)?await import(path.href):null;
function fixture(check:()=>Promise<void>,budget={used:0}){
 assert.ok(lib,'missing single-chain billing poller');
 let visible=true,id=0;const timers=new Map<number,()=>void>();let exhausted=0;
 const poller=lib.createBillingPoller({check,isVisible:()=>visible,budget,onExhausted:()=>{exhausted++;},schedule:(fn:()=>void)=>{timers.set(++id,fn);return id;},cancel:(n:unknown)=>{timers.delete(n as number);}});
 return {poller,timers,budget,setVisible:(v:boolean)=>{visible=v;poller.visibilityChanged();},fire:()=>{const next=timers.entries().next().value;assert.ok(next);timers.delete(next[0]);next[1]();},exhausted:()=>exhausted};
}
const settle=async()=>{await Promise.resolve();await Promise.resolve();};
test('returning visible during a running check leaves exactly one next timer',async()=>{
 let done=()=>{};let calls=0;const f=fixture(()=>{calls++;return new Promise<void>(r=>{done=r;});});
 f.poller.start();f.fire();assert.equal(calls,1);f.setVisible(false);f.setVisible(true);f.setVisible(true);
 assert.equal(f.timers.size,0,'no timer competes with the running call');done();await settle();assert.equal(f.timers.size,1);
 f.poller.dispose();assert.equal(f.timers.size,0);
});
test('twenty automatic checks exhaust the shared budget even across remounts',async()=>{
 let calls=0;const f=fixture(async()=>{calls++;});f.poller.start();
 for(let i=0;i<20;i++){f.fire();await settle();}
 assert.equal(calls,20);assert.equal(f.budget.used,20);assert.equal(f.timers.size,0);assert.equal(f.exhausted(),1);
 f.setVisible(false);f.setVisible(true);assert.equal(f.timers.size,0);assert.equal(calls,20);
 f.poller.dispose();
 const next=fixture(async()=>{calls++;},f.budget);next.poller.start();assert.equal(next.timers.size,0);assert.equal(calls,20);assert.equal(next.exhausted(),1);next.poller.dispose();
});
test('disposing or hiding an in-flight call cannot leave a polling tail',async()=>{
 let done=()=>{};const f=fixture(()=>new Promise<void>(r=>{done=r;}));f.poller.start();f.fire();f.setVisible(false);done();await settle();assert.equal(f.timers.size,0);
 f.setVisible(true);f.fire();f.poller.dispose();done();await settle();assert.equal(f.timers.size,0);f.setVisible(true);assert.equal(f.timers.size,0);
});
test('a rejected check still schedules only one recoverable next read',async()=>{
 const f=fixture(async()=>{throw Error('fictional network loss');});f.poller.start();f.fire();await settle();assert.equal(f.timers.size,1);f.poller.dispose();
});

test('panel manual check does not reset or restart the exhausted automatic budget',()=>{
 const panel=readFileSync(new URL('../src/components/payments/BillingPaymentPanel.tsx',import.meta.url),'utf8');
 const manual=panel.match(/onClick=\{([^\n]*?)\}>Проверить оплату<\/button>/)?.[1];
 assert.ok(manual,'manual check must remain available');
 assert.match(manual,/controller\?\.check\(\)/);
 assert.doesNotMatch(manual,/pollBudget|setPollExhausted|\.start\(/);
});
