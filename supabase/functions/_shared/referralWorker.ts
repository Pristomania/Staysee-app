import type {BillingSession} from './robokassaBillingWorker.ts';
/** Local liability settlement only; no provider call and no new worker permissions. */
export async function matureBillingReferralRewards(session:BillingSession,enabled:boolean):Promise<void>{
 if(enabled)await session.query('SELECT public.mature_referral_rewards(100)');
}
