import type {BillingCart,BillingCheckout} from './billingClient';
import type{BillingAttemptState}from'./billingAttempt';
export function billingCheckoutCanResume(enabled:boolean,state:BillingAttemptState):boolean{
 return !!(enabled&&state.attempt&&(!state.attempt.orderId||state.result?.order.status==='pending'&&state.phase==='pending')&&state.error!=='storage');
}
/** Does not clear/recreate a journal, accept terms or issue another checkout. */
export async function transitionBillingCheckout(cart:BillingCart,checkout:BillingCheckout,signal:AbortSignal,submit:(cart:BillingCart,checkout:BillingCheckout,signal:AbortSignal)=>Promise<void>):Promise<'submitted'|'failed'|'cancelled'>{
 if(signal.aborted)return 'cancelled';
 try{await submit(cart,checkout,signal);return signal.aborted?'cancelled':'submitted';}
 catch{return signal.aborted?'cancelled':'failed';}
}
