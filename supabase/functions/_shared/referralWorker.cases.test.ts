import assert from 'node:assert/strict';
import {test} from 'node:test';
import {matureBillingReferralRewards} from './referralWorker.ts';
test('default-off worker makes no new query; enabled worker calls only bounded local maturation',async()=>{
 let calls=0;const session={query:async(sql:string)=>{calls++;assert.equal(sql,'SELECT public.mature_referral_rewards(100)');return {rows:[]};}};
 await matureBillingReferralRewards(session,false);assert.equal(calls,0);await matureBillingReferralRewards(session,true);assert.equal(calls,1);
});
