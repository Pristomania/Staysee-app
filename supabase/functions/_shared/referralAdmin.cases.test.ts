import assert from 'node:assert/strict';
import {test} from 'node:test';
import {parseAdminRequest,adminRpcCall} from './adminGuard.ts';
const id='11111111-1111-4111-8111-111111111111',admin='22222222-2222-4222-8222-222222222222';
test('referral corrections bind the verified administrator, never a body administrator',()=>{
 const parsed=parseAdminRequest({action:'referral_adjust',params:{user_id:id,amount_kopecks:10000,reason:'Verified correction',request_id:id,admin_id:id}});
 assert.equal(parsed.ok,true);if(!parsed.ok)return;
 const call=adminRpcCall(parsed.action,parsed.params,admin);assert.equal(call.name,'admin_referral_adjust');assert.equal(call.args.p_admin_id,admin);
 assert.equal(parseAdminRequest({action:'referral_adjust',params:{user_id:id,amount_kopecks:1.5,reason:'bad',request_id:id}}).ok,false);
});
