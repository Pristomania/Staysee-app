export type CheckoutExpiryBudget=Map<string,{used:number;last:number}>;
type Options={orders:readonly {orderId:string;expiresAt:string;disposition:string}[];budget:CheckoutExpiryBudget;
 now:()=>number;isVisible:()=>boolean;onRefresh:()=>void;schedule:(fn:()=>void,delay:number)=>unknown;cancel:(timer:unknown)=>void};
/** Expiry is a reason to READ the server, never to declare a payment cancelled.
 * Bounded per order across effect remounts; hidden tabs produce no timer tail. */
export function createCheckoutExpiryPoller(options:Options){
 let disposed=false,requested=false,timer:unknown=null;
 const clear=()=>{if(timer!==null){options.cancel(timer);timer=null;}};
 const next=()=>options.orders.filter(o=>['resumable','checking'].includes(o.disposition))
  .map(o=>{const b=options.budget.get(o.orderId),expiry=Date.parse(o.expiresAt);return{id:o.orderId,used:b?.used??0,at:b?Math.max(expiry+120000,b.last+60000):expiry};})
  .filter(o=>Number.isFinite(o.at)&&o.used<6).sort((a,b)=>a.at-b.at)[0];
 const schedule=()=>{
  clear();if(disposed||requested||!options.isVisible())return;const candidate=next();if(!candidate)return;
  const now=options.now();if(!Number.isFinite(now))return;
  timer=options.schedule(()=>{timer=null;if(disposed||!options.isVisible())return;
   const current=next();if(!current)return;if(current.at>options.now()){schedule();return;}
   options.budget.set(current.id,{used:current.used+1,last:options.now()});
   requested=true;options.onRefresh(); // Owner re-arms only after its current read completes.
  },Math.min(2147483647,Math.max(0,candidate.at-now)));
 };
 return{start:schedule,visibilityChanged:schedule,dispose:()=>{disposed=true;clear();}};
}
