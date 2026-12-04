import assert from 'node:assert/strict';
import {test} from 'node:test';
import {bonusSelection,captureReferralInvitation,readReferralInvitation,parseReferralMoneyInput} from '../src/lib/referralViewModel';
test('admin money input parses kopecks exactly and rejects fractional or exponential tricks',()=>{
 assert.equal(parseReferralMoneyInput('118,27'),11827);assert.equal(parseReferralMoneyInput('-0.29'),-29);
 for(const text of ['1e4','1.001','NaN','','--1','10000001'])assert.throws(()=>parseReferralMoneyInput(text));
});
test('available spend excludes reserves and pending rewards, never exceeds 30%',()=>{
 assert.deepEqual(bonusSelection(249000,100000),{bonusKopecks:74700,payableKopecks:174300});
 assert.deepEqual(bonusSelection(99000,-10000),{bonusKopecks:0,payableKopecks:99000});
});
test('invitation capture rejects duplicate, malformed and stale codes and does not replace an earlier invite',()=>{
 const map=new Map<string,string>(),storage={getItem:(k:string)=>map.get(k)??null,setItem:(k:string,v:string)=>{map.set(k,v);},removeItem:(k:string)=>{map.delete(k);}};
 captureReferralInvitation('?ref='+('a'.repeat(32)),storage,1000);assert.equal(readReferralInvitation(storage,1001),'a'.repeat(32));
 captureReferralInvitation('?ref='+('b'.repeat(32)),storage,1002);assert.equal(readReferralInvitation(storage,1003),'a'.repeat(32));
 assert.equal(readReferralInvitation(storage,1000+8*86400000),null);
 captureReferralInvitation('?ref='+('b'.repeat(32))+'&ref='+('c'.repeat(32)),storage,1000);assert.equal(readReferralInvitation(storage,1001),null);
 captureReferralInvitation('?ref=email@example.invalid',storage,1000);assert.equal(readReferralInvitation(storage,1001),null);
});
