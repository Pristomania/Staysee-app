import type {SubscriptionState} from './billingClient';
import {parseServerTimestampMicros} from './serverTime';

export type SubscriptionPresentationInput=Pick<SubscriptionState,'planId'|'accessUntil'>&{status?:SubscriptionState['status']};
/** A journal row is not an entitlement. The verified plan controller owns expiry
 * and its server-anchored clock; device time never decides whether access acts. */
export function subscriptionPresentation(s:SubscriptionPresentationInput,currentTier:'free'|'basic'|'premium'|null,purchasedAccessUntil:string|null){
 const status=s.status??(s.accessUntil?'active':'pending');
 if(status==='pending')return 'pending';
 if(status==='replaced')return 'historical';
 if(currentTier===null)return 'unknown';
 const until=parseServerTimestampMicros(s.accessUntil),current=parseServerTimestampMicros(purchasedAccessUntil);
 if(until!==null&&current!==null&&until===current&&currentTier===s.planId)return 'current';
 if(status==='failed')return 'failed';
 return s.accessUntil?(currentTier==='free'?'ended':'historical'):'unconfirmed';
}
