import {buildLiveCheckout,type LiveCheckoutConfig} from './robokassaLiveCheckout.ts';
export type BillingSession={query:(sql:string,args?:unknown[])=>Promise<{rows:Record<string,unknown>[]}>};
export type BillingFetch=(url:string,init:RequestInit)=>Promise<Response>;
export async function listBillingRenewals(session:BillingSession,referralsInstalled=false,testPromosInstalled=false):Promise<string[]>{
 if(testPromosInstalled)await session.query('SELECT public.pause_stale_test_promos()');
 const hold=referralsInstalled?' AND NOT EXISTS(SELECT 1 FROM public.referral_renewal_holds h WHERE h.subscription_id=s.id AND h.due_at=s.next_charge_at)':'';
 const rows=(await session.query("SELECT s.id FROM public.billing_subscriptions s JOIN public.billing_product_prices p ON p.product_id=s.plan_id WHERE s.status='active' AND s.auto_renew AND public.billing_renewal_dispatch_email(s.id) IS NOT NULL AND s.next_charge_at<=clock_timestamp() AND NOT EXISTS(SELECT 1 FROM public.billing_checkout_details d WHERE d.subscription_id=s.id AND d.due_at=s.next_charge_at) AND NOT EXISTS(SELECT 1 FROM public.billing_live_orders o JOIN public.billing_checkout_details d ON d.order_id=o.id WHERE o.user_id=s.user_id AND o.status='pending' AND o.product_id IN ('basic','premium') AND d.phase='initial' AND d.dispatch_state IS DISTINCT FROM 'failed') AND (p.amount_kopecks=coalesce(s.last_billed_amount_kopecks,s.accepted_amount_kopecks) OR EXISTS(SELECT 1 FROM public.billing_price_notices n WHERE n.subscription_id=s.id AND n.price_revision=p.revision AND n.amount_kopecks=p.amount_kopecks AND n.delivered_at<=clock_timestamp()-interval '10 days'))"+hold+" ORDER BY s.next_charge_at LIMIT 3")).rows;
 const ids=rows.map(row=>String(row.id));
 if(testPromosInstalled){
  const testIds=(await session.query('SELECT public.list_due_test_promo_renewals() AS value')).rows[0]?.value;
  if(testIds!==undefined&&(!Array.isArray(testIds)||testIds.length>1||testIds.some(id=>typeof id!=='string'||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id))))throw Error('invalid_test_renewal_list');
  return [...new Set([...(testIds as string[]|undefined??[]),...ids])].slice(0,3);
 }
 return ids;
}
export function billingWorkerAuthorized(req:Request,enabled:boolean,secret:string):boolean{
 if(!enabled||req.method!=='POST'||req.headers.has('origin')||new URL(req.url).search||!/^[a-f0-9]{64}$/.test(secret))return false;
 const offered=req.headers.get('authorization')??'',expected='Bearer '+secret;if(offered.length!==expected.length)return false;
 let diff=0;for(let i=0;i<expected.length;i++)diff|=offered.charCodeAt(i)^expected.charCodeAt(i);return diff===0;
}
const value=async(session:BillingSession,sql:string,args:unknown[]=[])=> (await session.query(sql,args)).rows[0]?.value;
/** Bounded even if the body stalls after response headers. Never follows redirects with signed fields. */
async function post(fetchImpl:BillingFetch,url:string,fields:Record<string,string>,limit:number):Promise<string>{
 const abort=new AbortController();let reader:ReadableStreamDefaultReader<Uint8Array>|undefined,timer:ReturnType<typeof setTimeout>|undefined;
 try{return await Promise.race([new Promise<never>((_,reject)=>{timer=setTimeout(()=>{abort.abort();void reader?.cancel().catch(()=>{});reject(Error('provider_timeout'));},8000);}),
  (async()=>{const res=await fetchImpl(url,{method:'POST',redirect:'error',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams(fields).toString(),signal:abort.signal});
   if(!res.ok)throw Error('provider_unavailable');reader=res.body?.getReader();if(!reader)throw Error('provider_unavailable');let size=0;const chunks:Uint8Array[]=[];
   for(;;){abort.signal.throwIfAborted();const c=await reader.read();if(c.done)break;size+=c.value.length;if(size>limit)throw Error('provider_response_too_large');chunks.push(c.value);}
   abort.signal.throwIfAborted();const bytes=new Uint8Array(size);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.length;}return new TextDecoder('utf-8',{fatal:true}).decode(bytes);
  })()]);
 }finally{clearTimeout(timer);abort.abort();void reader?.cancel().catch(()=>{});}
}
export async function dispatchBillingRenewal(session:BillingSession,subscriptionId:string,config:LiveCheckoutConfig,fetchImpl:BillingFetch=fetch,testPromosInstalled=false):Promise<string>{
 if(!config.enabled||config.merchantLogin!=='StaySee_AI'||!config.password1?.trim()||/[\r\n:]/.test(config.password1)||(config.testPasswords??[]).includes(config.password1))return 'disabled';
 const owner=await value(session,'SELECT user_id AS value FROM public.billing_subscriptions WHERE id=$1',[subscriptionId]);if(typeof owner!=='string')return 'nothing_due';
 const locked=(await session.query("SELECT pg_try_advisory_lock(hashtextextended('billing-renew:'||$1::text,0)) AS locked,pg_backend_pid() AS pid",[owner])).rows[0];
 if(locked?.locked!==true)return 'busy';
 const release=async()=>{const released=await value(session,"SELECT pg_advisory_unlock(hashtextextended('billing-renew:'||$1::text,0)) AS value",[owner]);if(released!==true)throw Error('billing_session_lost');};
 let order:Record<string,unknown>|null=null,sendStarted=false;
 try{
  let email=await value(session,'SELECT public.billing_renewal_dispatch_email($1) AS value',[subscriptionId]);
  if(typeof email!=='string'&&testPromosInstalled)email=await value(session,'SELECT public.test_promo_dispatch_email($1) AS value',[subscriptionId]);
  if(typeof email!=='string')return 'missing_email';
  order=await value(session,'SELECT public.prepare_billing_renewal($1) AS value',[subscriptionId]) as Record<string,unknown>|null;
  if(!order)return 'nothing_due';
  const form=await buildLiveCheckout(order,config,email,Date.now(),String(order.parent_invoice_id));
  // Detect reconnection to another physical session and account changes before committing to the outbound call.
  const ready=await value(session,'SELECT public.authorize_billing_dispatch($1,$2) AS value',[order.id,locked.pid]);
  if(ready!==true)return 'not_sent';
  sendStarted=true;
  const body=(await post(fetchImpl,form.action,form.fields,512)).trim();
  const state=(body===`OK${form.fields.InvoiceID}`||body===`OK+${form.fields.InvoiceID}`)?'accepted':'unknown';
  await value(session,'SELECT public.mark_billing_dispatch($1,$2) AS value',[order.id,state]);return state;
 }catch{
  if(!order)throw Error('billing_prepare_failed');
  try{await value(session,'SELECT public.mark_billing_dispatch($1,$2) AS value',[order.id,sendStarted?'unknown':'not_sent']);}catch{/* Committed attempt + delayed outbox survive worker/connection loss. */}
  return 'unknown';
 }finally{
  await release();
 }
}
export async function drainBillingNotifications(session:BillingSession,deliver:(row:Record<string,unknown>)=>Promise<boolean>,limit=4):Promise<void>{
 for(let i=0;i<Math.max(0,Math.min(10,limit));i++){
  const row=await value(session,'SELECT public.claim_billing_notification() AS value') as Record<string,unknown>|null;if(!row)return;
  let delivered=false;try{delivered=await deliver(row)===true;}catch{/* Only this leased channel is retried. */}
  await value(session,'SELECT public.finish_billing_notification($1,$2,$3) AS value',[row.id,row.lease_token,delivered]);
 }
}
export async function providerOperationState(invoice:string,config:{merchantLogin:string;password2:string},fetchImpl:BillingFetch=fetch):Promise<number|null>{
 if(!/^[1-9]\d{0,15}$/.test(invoice)||config.merchantLogin!=='StaySee_AI'||!config.password2?.trim()||/[\r\n:]/.test(config.password2))return null;
 try{
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(`${config.merchantLogin}:${invoice}:${config.password2}`));
  const xml=await post(fetchImpl,'https://auth.robokassa.ru/Merchant/WebService/Service.asmx/OpStateExt',{
   MerchantLogin:config.merchantLogin,InvoiceID:invoice,Signature:Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('')},16384);
  if(/<!|&/.test(xml))return null; // No DTD, external entities or entity expansion; not a general XML parser.
  const one=(tag:string,source:string)=>{const matches=Array.from(source.matchAll(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`,'g')));return matches.length===1?matches[0][1]:null;};
  const result=one('Result',xml),state=one('State',xml);if(result===null)return null;
  if(one('Code',result)?.trim()==='3'&&state===null)return -3;
  if(state===null||one('Code',result)?.trim()!=='0')return null;
  const raw=one('Code',state)?.trim();if(!raw||!/^(5|10|20|50|60|80|100)$/.test(raw))return null;
  return Number(raw);
 }catch{return null;}
}
