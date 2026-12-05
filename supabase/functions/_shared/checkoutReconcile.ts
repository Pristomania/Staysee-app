import{isInvoiceId}from'./robokassaTestProtocol.ts';
export type CheckoutCheckClaim={orderId:string;invoiceId:string;token:string};
type Deps={claim:(userId:string,preferredOrder:string|null,signal:AbortSignal)=>Promise<unknown>;
 state:(invoice:string)=>Promise<number|null>;
 finish:(userId:string,claim:CheckoutCheckClaim,state:number|null,signal:AbortSignal)=>Promise<void>};
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(x);
/** Read-only provider lookup for at most one leased OWN expired initial invoice.
 * Never invokes create, renewal preparation, dispatch or grant operations. */
export async function reconcileExpiredInitialCheckout(deps:Deps,userId:string,preferredOrder:string|null,signal:AbortSignal):Promise<void>{
 signal.throwIfAborted();if(!uuid(userId)||(preferredOrder!==null&&!uuid(preferredOrder)))throw Error('invalid_checkout_check');
 const raw=await deps.claim(userId,preferredOrder,signal);signal.throwIfAborted();if(raw===null)return;
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('invalid_checkout_check');
 const c=raw as Record<string,unknown>;
 if(Object.keys(c).sort().join(',')!=='invoiceId,orderId,token'||!uuid(c.orderId)||!uuid(c.token)||!isInvoiceId(c.invoiceId))throw Error('invalid_checkout_check');
 const claim:CheckoutCheckClaim={orderId:c.orderId,invoiceId:String(c.invoiceId),token:c.token};
 let state:number|null=null;
 try{const found=await deps.state(claim.invoiceId);if(typeof found==='number'&&[-3,5,10,20,50,60,80,100].includes(found))state=found;}catch{/* A network failure is unknown, never proof of absence. */}
 signal.throwIfAborted();await deps.finish(userId,claim,state,signal);
}
