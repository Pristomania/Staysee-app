import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createReferralHttp} from './referralHttp.ts';
const id='11111111-1111-4111-8111-111111111111';

test('notice listing and explicit close remain available with admissions paused, never accepts a body owner',async()=>{
 const actions:string[]=[];const handler=createReferralHttp({enabled:true,admissionsEnabled:false,authenticate:async()=>({id,token:'fictional'}),operate:async(_u,action)=>{actions.push(action);return action==='notices'?{rows:[]}:{dismissed:true};}});
 const request=(body:unknown)=>new Request('https://app.example.invalid/',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
 assert.equal((await handler(request({action:'notices',offset:0}))).status,200);
 assert.equal((await handler(request({action:'dismiss_notice',noticeId:id}))).status,200);
 assert.equal((await handler(request({action:'dismiss_notice',noticeId:id,userId:id}))).status,400);
 assert.deepEqual(actions,['notices','dismiss_notice']);
});
test('paused admissions keep wallet reads and unreserve usable but reject new invitations',async()=>{
 const handler=createReferralHttp({enabled:true,admissionsEnabled:false,authenticate:async()=>({id,token:'fictional'}),operate:async(_u,action)=>action==='wallet'?{enabled:false}: {reservedKopecks:0}});
 assert.equal((await handler(new Request('https://app.example.invalid/'))).status,200);
 const request=(body:unknown)=>new Request('https://app.example.invalid/',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
 assert.equal((await handler(request({action:'reserve',subscriptionId:id,enabled:false,expectedBonusKopecks:0,expectedPriceKopecks:249000,expectedDueAt:'2099-01-01T00:00:00Z',expectedPriceRevision:1}))).status,200);
 assert.equal((await handler(request({action:'claim',code:'a'.repeat(32)}))).status,409);
});
test('referral writes use the verified identity, never an owner supplied by the body',async()=>{
 let calls=0;
 const handler=createReferralHttp({enabled:true,authenticate:async()=>({id,token:'fictional'}),operate:async(user,action,params)=>{calls++;assert.equal(user.id,id);assert.equal(action,'claim');assert.equal(params.code,'a'.repeat(32));return {claimed:true,duplicate:false};}});
 const request=(body:unknown)=>new Request('https://app.example.invalid/',{method:'POST',headers:{'content-type':'application/json',origin:'https://app.stayseeai.online'},body:JSON.stringify(body)});
 assert.equal((await handler(request({action:'claim',code:'a'.repeat(32),userId:id}))).status,400);assert.equal(calls,0);
 const result=await handler(request({action:'claim',code:'a'.repeat(32)}));assert.equal(result.status,200);assert.deepEqual(await result.json(),{claimed:true,duplicate:false});assert.equal(calls,1);
});
test('closed gate, guest, foreign origin and duplicate JSON keys never touch money',async()=>{
 let calls=0;const deps={enabled:true,authenticate:async()=>null,operate:async()=>{calls++;return {};}};
 assert.equal((await createReferralHttp(deps)(new Request('https://app.example.invalid/'))).status,401);
 assert.equal((await createReferralHttp({...deps,enabled:false})(new Request('https://app.example.invalid/'))).status,503);
 assert.equal((await createReferralHttp(deps)(new Request('https://app.example.invalid/',{headers:{origin:'https://evil.invalid'}}))).status,403);
 const handler=createReferralHttp({...deps,authenticate:async()=>({id,token:'fictional'})});
 assert.equal((await handler(new Request('https://app.example.invalid/',{method:'POST',headers:{'content-type':'application/json'},body:'{"action":"claim","code":"a","code":"b"}'}))).status,400);assert.equal(calls,0);
});
test('bonus reserve rejects fractional, negative and out-of-range amounts',async()=>{
 let calls=0;const handler=createReferralHttp({enabled:true,authenticate:async()=>({id,token:'fictional'}),operate:async()=>{calls++;return {};}});
 for(const amount of [-1,0.5,NaN,1000000001]){
  const res=await handler(new Request('https://app.example.invalid/',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action:'reserve',subscriptionId:id,enabled:true,expectedBonusKopecks:amount})}));assert.equal(res.status,400);
 }assert.equal(calls,0);
});
