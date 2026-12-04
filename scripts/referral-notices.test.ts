import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createReferralApi} from '../src/lib/referralClient';
import {referralNoticeText,conditionalRenewalReady} from '../src/lib/referralNotices';
const id='11111111-1111-4111-8111-111111111111';
const notice={id,reason:'invited_purchase_refund',createdAt:'2026-12-04T10:00:00Z',reversedKopecks:60000,previousPayableKopecks:189000,payableKopecks:249000,dueAt:'2026-12-20T10:00:00Z',paidAt:null,paidKopecks:null} as const;
const api=(value:unknown)=>createReferralApi({baseUrl:'https://example.invalid/supabase',anonKey:'public',userId:id,session:async()=>({userId:id,token:'fictional'}),fetch:async()=>Response.json(value)});
test('notice explains a future correction and actual affected-cycle debit after payment, never next-cycle price',()=>{
 assert.match(referralNoticeText(notice),/600/,'the amount of reversed points must be visible');
 assert.match(referralNoticeText(notice),/следующего продления/i);assert.match(referralNoticeText(notice),/2.490/);assert.doesNotMatch(referralNoticeText(notice),/списано/i);
 const paid=referralNoticeText({...notice,paidAt:'2026-12-20T10:01:00Z',paidKopecks:249000});assert.match(paid,/списано/i);assert.doesNotMatch(paid,/будет списано/i);
 assert.match(referralNoticeText({...notice,previousPayableKopecks:null,payableKopecks:null,dueAt:null}),/бонусный баланс/i);
});
test('conditional selection cannot use old, missing or mismatching legal metadata',()=>{
 assert.equal(conditionalRenewalReady(null,null,{version:'1.0',hash:'a'.repeat(64)}),false);
 assert.equal(conditionalRenewalReady('1.0','a'.repeat(64),{version:'1.0',hash:'a'.repeat(64)}),false);
 assert.equal(conditionalRenewalReady('1.1','a'.repeat(64),{version:'1.1',hash:'b'.repeat(64)}),false);
 assert.equal(conditionalRenewalReady('1.1','a'.repeat(64),{version:'1.1',hash:'a'.repeat(64)}),true);
});
test('client validates bounded owner notices and rejects leaked friend data, broken money and ambiguous payment state',async()=>{
 assert.deepEqual(await api({rows:[notice]}).notices(0,new AbortController().signal),[notice]);
 for(const patch of [{friendEmail:'private@example.invalid'},{payableKopecks:0.1},{paidAt:'2026-12-20',paidKopecks:null},{dueAt:'not-a-date'},{reason:'other'}]){
  await assert.rejects(api({rows:[{...notice,...patch}]}).notices(0,new AbortController().signal),/invalid_response/);
 }
});
test('notice dismissal requires confirmed owner response and does not replay after session change',async()=>{
 assert.equal(await api({dismissed:true}).dismissNotice(id,new AbortController().signal),true);
 await assert.rejects(api({dismissed:false}).dismissNotice(id,new AbortController().signal),/dismissal_not_confirmed/);
 let calls=0,sessions=0;const changed=createReferralApi({baseUrl:'https://example.invalid/supabase',anonKey:'public',userId:id,session:async()=>({userId:++sessions===1?id:'22222222-2222-4222-8222-222222222222',token:'fictional'}),fetch:async()=>{calls++;return Response.json({dismissed:true});}});
 await assert.rejects(changed.dismissNotice(id,new AbortController().signal),/session_changed/);assert.equal(calls,1);
});
