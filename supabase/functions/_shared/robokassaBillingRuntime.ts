import postgres from 'npm:postgres@4.2.0';
import {billingWorkerAuthorized,dispatchBillingRenewal,drainBillingNotifications,listBillingRenewals,providerOperationState,type BillingSession} from './robokassaBillingWorker.ts';
import {ownerAlertMailer} from './ownerAlert.ts';
import {ownerChannels} from './providerAlert.ts';
import {sendPostboxMail} from './postboxMail.ts';
import {billingNotificationText} from './robokassaBillingMail.ts';
import {matureBillingReferralRewards} from './referralWorker.ts';
import {deliverCustomerBillingMail} from './billingCustomerMail.ts';

async function deliver(row:Record<string,unknown>,session:BillingSession):Promise<boolean>{
 const text=billingNotificationText(row);
 if(row.channel==='owner_email')return await ownerAlertMailer()?.(text)??false;
 if(row.channel==='owner_telegram')return await ownerChannels(text,{mailer:null})[0]?.()??false;
 return await deliverCustomerBillingMail(row,session,async mail=>{
  const user=Deno.env.get('POSTBOX_SMTP_USER'),password=Deno.env.get('POSTBOX_SMTP_PASSWORD');if(!user||!password)return false;
  await sendPostboxMail({user,password,from:'"StaySee AI" <no-reply@staysee.ru>',...mail});return true;
 });
}
export function serveBillingWorker():void{
 const operational=Deno.env.get('ROBOKASSA_BILLING_WORKER_ENABLED')==='1'&&Deno.env.get('ROBOKASSA_MODE')==='live';
 const config={enabled:operational&&Deno.env.get('ROBOKASSA_LIVE_CREATE_ENABLED')==='1'&&Deno.env.get('ROBOKASSA_LIVE_RESULT_ENABLED')==='1',
  merchantLogin:Deno.env.get('ROBOKASSA_LIVE_MERCHANT_LOGIN')??'',password1:Deno.env.get('ROBOKASSA_LIVE_PASSWORD_1')??'',
  testPasswords:['ROBOKASSA_TEST_PASSWORD_1','ROBOKASSA_TEST_PASSWORD_2'].map(n=>Deno.env.get(n)??'').filter(Boolean)};
 const secret=Deno.env.get('BILLING_WORKER_SECRET')??'',connection=Deno.env.get('BILLING_DATABASE_URL')??'',password2=Deno.env.get('ROBOKASSA_LIVE_PASSWORD_2')??'';
 Deno.serve(async req=>{
  const respond=(status:number,body:string)=>new Response(body,{status,headers:{'cache-control':'no-store','content-type':'text/plain; charset=utf-8'}});
  if(!operational)return respond(503,'billing_disabled');
  if(!billingWorkerAuthorized(req,operational,secret))return respond(403,'forbidden');
  const credentialsValid=config.merchantLogin==='StaySee_AI'&&!!config.password1.trim()&&!!password2.trim()&&!/[\r\n:]/.test(config.password1+password2)
    &&config.password1!==password2&&!config.testPasswords.includes(config.password1)&&!config.testPasswords.includes(password2);
  let url:URL;try{url=new URL(connection);if(!['postgres:','postgresql:'].includes(url.protocol))throw Error();}catch{return respond(503,'billing_unconfigured');}
  const pool=postgres(connection,{max:1,connect_timeout:5,idle_timeout:5,prepare:false});
  let reserved:Awaited<ReturnType<typeof pool.reserve>>|undefined;
  try{
   reserved=await pool.reserve();const conn=reserved;
   // Private connection, never a transaction-pooler address: session advisory locks are required.
   await conn.unsafe("SET ROLE staysee_billing_worker; SET statement_timeout='5s'; SET lock_timeout='3s'");
   const session:BillingSession={query:async(sql,args=[])=>({rows:await conn.unsafe(sql,args as never[]) as unknown as Record<string,unknown>[]})};
   let cycleFailed=config.enabled&&!credentialsValid;
   try{
    await matureBillingReferralRewards(session,Deno.env.get('STAYSEE_REFERRALS_INSTALLED')==='1');
    await session.query('SELECT public.queue_billing_notices()');
    // An expired initial checkout may have money in flight too. Only authoritative absence after its cutoff closes it.
    const unresolved=await session.query("SELECT o.id,o.invoice_id,d.reconcile_checked_at::text AS observed_check FROM public.billing_live_orders o JOIN public.billing_checkout_details d ON d.order_id=o.id WHERE o.status='pending' AND ((d.phase='renewal' AND d.dispatch_state NOT IN ('failed','not_sent') AND d.dispatch_at<clock_timestamp()-interval '10 minutes') OR (d.phase='initial' AND d.dispatch_state IS DISTINCT FROM 'failed' AND o.expires_at+interval '2 minutes'<=clock_timestamp() AND (d.checkout_reconcile_until IS NULL OR d.checkout_reconcile_until<=clock_timestamp()))) AND (d.reconcile_checked_at IS NULL OR d.reconcile_checked_at<clock_timestamp()-CASE WHEN d.phase='initial' THEN interval '1 minute' ELSE interval '30 minutes' END) ORDER BY d.reconcile_checked_at NULLS FIRST,coalesce(d.dispatch_at,o.expires_at) LIMIT 2");
    if(credentialsValid)for(const o of unresolved.rows){const state=await providerOperationState(String(o.invoice_id),{merchantLogin:config.merchantLogin,password2});await session.query('SELECT public.record_billing_provider_state_checked($1,$2,$3)',[o.id,state,o.observed_check]);}
    // Closing new sales stops charges, not the reconciliation/notification queue for existing money.
    if(config.enabled&&credentialsValid)for(const id of await listBillingRenewals(session,Deno.env.get('STAYSEE_REFERRALS_INSTALLED')==='1',Deno.env.get('STAYSEE_TEST_PROMOS_INSTALLED')==='1')){
     try{await dispatchBillingRenewal(session,id,config,fetch,Deno.env.get('STAYSEE_TEST_PROMOS_INSTALLED')==='1');}catch{cycleFailed=true;}
    }
   }catch{cycleFailed=true;}
   // A rolled-back preparation must not starve already committed payment alerts.
   await drainBillingNotifications(session,row=>deliver(row,session));
   if(cycleFailed){console.error('[billing] cycle_incomplete');return respond(503,'billing_cycle_incomplete');}
   return respond(200,'billing_cycle_complete');
  }catch{console.error('[billing] cycle_incomplete');return respond(503,'billing_cycle_incomplete');}
  finally{try{await reserved?.release();}finally{await pool.end({timeout:1});}}
 });
}
