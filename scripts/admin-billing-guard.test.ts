import assert from 'node:assert/strict';
import test from 'node:test';
import {parseAdminRequest,adminRpcCall} from '../supabase/functions/_shared/adminGuard';
const owner='11111111-1111-4111-8111-111111111111',order='22222222-2222-4222-8222-222222222222',admin='33333333-3333-4333-8333-333333333333';
test('billing operations use verified admin identity and strictly bounded exact-order confirmation',()=>{
 const input={action:'confirm_full_refund',params:{order_id:order,user_id:owner,invoice_id:'2000000000001',amount_kopecks:249000,request_id:order,admin_id:owner}};
 const parsed=parseAdminRequest(input);assert.equal(parsed.ok,true);if(!parsed.ok)return;
 assert.deepEqual(adminRpcCall(parsed.action,parsed.params,admin),{name:'admin_record_full_billing_refund',args:{p_admin_id:admin,p_order_id:order,p_expected_user:owner,p_expected_invoice:'2000000000001',p_amount_kopecks:249000,p_request_id:order}});
 for(const patch of [{amount_kopecks:0},{amount_kopecks:2490.1},{invoice_id:'1 OR 1=1'},{request_id:'anything'},{order_id:owner+'x'}])assert.equal(parseAdminRequest({...input,params:{...input.params,...patch}}).ok,false);
 assert.equal(parseAdminRequest({action:'billing_orders',params:{limit:101}}).ok,false);
 assert.equal(parseAdminRequest({action:'billing_orders',params:{search:'2000000000001',limit:50,offset:0}}).ok,true);
});
