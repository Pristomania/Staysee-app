import assert from 'node:assert/strict';
import {test} from 'node:test';
import {bonusSelection,canApplyBonuses,captureReferralInvitation,forgetReferralInvitation,readReferralInvitation,signUpInvitationMetadata,parseReferralMoneyInput} from '../src/lib/referralViewModel';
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

test('the code of the link goes into the registration data only when it is a real code, and is forgotten once the registration is made',()=>{
 const code='a1'.repeat(16);
 assert.deepEqual(signUpInvitationMetadata(code),{referral_code:code});
 for(const odd of [null,undefined,'',' '+code,code.toUpperCase(),code+'0',code.slice(1),'email@example.invalid',"x'; drop table y; --"])assert.deepEqual(signUpInvitationMetadata(odd as string),{},String(odd));
 const map=new Map<string,string>(),storage={getItem:(k:string)=>map.get(k)??null,setItem:(k:string,v:string)=>{map.set(k,v);},removeItem:(k:string)=>{map.delete(k);}};
 captureReferralInvitation('?ref='+code,storage,1000);assert.equal(readReferralInvitation(storage,1001),code);
 forgetReferralInvitation(storage);assert.equal(readReferralInvitation(storage,1002),null,'after the registration the code is not offered again');
 assert.doesNotThrow(()=>forgetReferralInvitation({getItem:()=>null,setItem:()=>{},removeItem:()=>{throw new Error('storage is blocked');}}),'blocked storage never stops a registration');
});
test('the link is remembered for 7 days in the browser itself, so closing the tab does not lose it',()=>{
 const map=new Map<string,string>(),storage={getItem:(k:string)=>map.get(k)??null,setItem:(k:string,v:string)=>{map.set(k,v);},removeItem:(k:string)=>{map.delete(k);}};
 const code='b2'.repeat(16);
 captureReferralInvitation('?ref='+code,storage,1000);
 assert.equal(readReferralInvitation(storage,1000+6*86400000),code);
 assert.equal(readReferralInvitation(storage,1000+7*86400000+1),null);
});

test('the points can be applied only when there are points to spend: a zero or a negative balance leaves the box inactive',()=>{
 assert.equal(canApplyBonuses({availableKopecks:0}),false);
 assert.equal(canApplyBonuses({availableKopecks:-500}),false);
 assert.equal(canApplyBonuses({availableKopecks:1}),true);
 assert.equal(canApplyBonuses({availableKopecks:60000}),true);
 assert.equal(canApplyBonuses(null),false,'no wallet loaded, nothing to apply');
});
