import assert from 'node:assert/strict';
import {test} from 'node:test';
import {buildReferralInvitation,shareReferralInvitation} from '../src/lib/referralSharing';
const code='a'.repeat(32);
test('invitation injects only the validated current owner code in the fixed application link',()=>{
 const invite=buildReferralInvitation(code);
 assert.equal(invite.url,'https://app.stayseeai.online/?ref=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
 assert.ok(invite.text.includes('скидка 5% на первую покупку'));
 assert.equal(invite.clipboardText,invite.text+'\n\n'+invite.url);
 const other=buildReferralInvitation('b'.repeat(32));assert.notEqual(other.url,invite.url);assert.ok(other.clipboardText.endsWith('https://app.stayseeai.online/?ref='+'b'.repeat(32)));
 for(const bad of ['',null,'../evil','A'.repeat(32),'x'.repeat(32),code+'&other=1'])assert.throws(()=>buildReferralInvitation(bad as string));
});
test('share delegates exactly title, text and personal URL to the native menu',async()=>{
 let payload:ShareData|null=null;
 assert.equal(await shareReferralInvitation(code,{share:async value=>{payload=value;}}),'shared');
 assert.deepEqual(payload,{title:'Стэйси',text:buildReferralInvitation(code).text,url:'https://app.stayseeai.online/?ref='+code});
});
test('unsupported platforms return an explicit fallback without attempting native sharing',async()=>{
 assert.equal(await shareReferralInvitation(code,{}),'unsupported');let attempts=0;
 assert.equal(await shareReferralInvitation(code,{canShare:()=>false,share:async()=>{attempts++;}}),'unsupported');assert.equal(attempts,0);
 assert.equal(await shareReferralInvitation(code,{canShare:()=>{throw Error('disabled');},share:async()=>{attempts++;}}),'unsupported');assert.equal(attempts,0);
});
test('native dismissal is not an error and does not retry or automatically copy anything',async()=>{
 let attempts=0;
 assert.equal(await shareReferralInvitation(code,{share:async()=>{attempts++;throw new DOMException('Dismissed','AbortError');}}),'cancelled');assert.equal(attempts,1);
});
test('native permission or transport errors become an explicit copy fallback, never a false success',async()=>{
 for(const error of [new DOMException('Blocked','NotAllowedError'),new Error('failed')]){
  assert.equal(await shareReferralInvitation(code,{share:async()=>{throw error;}}),'failed');
 }
});
