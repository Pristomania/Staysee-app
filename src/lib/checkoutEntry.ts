import type{BillingProduct}from'./billingClient';
/** Whitelist a product preview, never an arbitrary redirect, invoice or purchase. */
export function readCheckoutEntry(search:string):BillingProduct|null{
 const values=new URLSearchParams(search).getAll('checkout');
 return values.length===1&&['basic','premium','pack100','voice60'].includes(values[0])?values[0] as BillingProduct:null;
}
export function checkoutEntryDecision(requested:BillingProduct|null,state:{loading:boolean;signedIn:boolean;recovery:boolean}):{settled:boolean;product:BillingProduct|null}{
 if(state.loading)return{settled:false,product:null};
 return{settled:true,product:state.signedIn&&!state.recovery?requested:null};
}
/** Remove only our launch parameter, including during callbacks; preserve auth fields, hash and history state. */
export function clearCheckoutEntryUrl():void{
 if(typeof window==='undefined')return;
 const url=new URL(window.location.href);if(!url.searchParams.has('checkout'))return;
 url.searchParams.delete('checkout');window.history.replaceState(window.history.state,'',url.pathname+url.search+url.hash);
}
