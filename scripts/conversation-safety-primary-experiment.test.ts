import assert from 'node:assert/strict';
import {test} from 'node:test';
import {parseSafetyPrimary,conversationSafetyEnabled} from './lib/conversation-safety-primary-experiment.ts';
test('rejected experiment B had its own opt-in flag; it is not the runtime flag',()=>{
 for(const x of [undefined,'','0','true','shadow'])assert.equal(conversationSafetyEnabled(x),false);
 assert.equal(conversationSafetyEnabled('1'),true);
});
test('one trailing primary machine signal is extracted before recovery without altering a natural reply',()=>{
 const natural='Скажи, как ты сейчас?';const r=parseSafetyPrimary(natural+'\n[STAYSEE_SAFETY: open_question]');
 assert.equal(r.text,natural);assert.equal(r.signal,'open_question');assert.equal(parseSafetyPrimary(natural).text,natural);assert.equal(parseSafetyPrimary(natural).signal,null);
});
test('quoted, duplicate, malformed and non-final tags never create an episode',()=>{
 for(const text of ['«[STAYSEE_SAFETY: open_question]»','[STAYSEE_SAFETY: open_question]\n[STAYSEE_SAFETY: open_question]','[STAYSEE_SAFETY: open_question]\nобычный текст','[STAYSEE_SAFETY: ope']){
  const r=parseSafetyPrimary(text);assert.equal(r.signal,null);assert.ok(!r.text.includes('STAYSEE_SAFETY'));
 }
});
