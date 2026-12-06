import {createClient} from 'npm:@supabase/supabase-js@2.107.0';
import {createBillingHttp} from './robokassaBillingHttp.ts';
import {reconcileExpiredInitialCheckout} from './checkoutReconcile.ts';
import {providerOperationState} from './robokassaBillingWorker.ts';
import {validLiveResultConfig} from './robokassaLiveResult.ts';
export function serveBillingHttp(route:'create'|'subscription'):void{
 const url=Deno.env.get('SUPABASE_URL')??'',key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')??'',anon=Deno.env.get('SUPABASE_ANON_KEY')??'';
 const config={enabled:Deno.env.get('ROBOKASSA_LIVE_CREATE_ENABLED')==='1'&&Deno.env.get('ROBOKASSA_MODE')==='live',
  merchantLogin:Deno.env.get('ROBOKASSA_LIVE_MERCHANT_LOGIN')??'',password1:Deno.env.get('ROBOKASSA_LIVE_PASSWORD_1')??'',
  password2:Deno.env.get('ROBOKASSA_LIVE_PASSWORD_2')??'',resultEnabled:Deno.env.get('ROBOKASSA_LIVE_RESULT_ENABLED')==='1',
  testPasswords:['ROBOKASSA_TEST_PASSWORD_1','ROBOKASSA_TEST_PASSWORD_2'].map(n=>Deno.env.get(n)??'').filter(Boolean)};
 if(!url||!key||!anon){Deno.serve(()=>new Response('unavailable',{status:503,headers:{'cache-control':'no-store'}}));return;}
 const options={auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},global:{fetch:(input:RequestInfo|URL,init?:RequestInit)=>fetch(input,{...init,signal:init?.signal??AbortSignal.timeout(10000)})}};
 const db=createClient(url,key,options);
 const safeError=(message:string)=>new Error(['checkout_pending','test_promo_unavailable','live_creation_disabled','idempotency_conflict','monthly_order_pending','consent_mismatch','monthly_plan_not_purchasable','terms_not_effective','subscription_not_found','voice_pack_needs_plan','too_many_orders','renewal_not_resolved','referral_quote_changed','referral_quote_invalid','referral_first_order_pending','referral_client_update_required','referrals_disabled','referral_rules_not_ready'].includes(message)?message:'billing_unavailable');
 const reconcile=async(userId:string,orderId:string|null,signal:AbortSignal)=>{
  if(!validLiveResultConfig({enabled:Deno.env.get('ROBOKASSA_MODE')==='live'&&config.resultEnabled,merchantLogin:config.merchantLogin,password2:config.password2,testPasswords:config.testPasswords}))return;
  await reconcileExpiredInitialCheckout({
   claim:async(owner,preferred,abort)=>{const r=await db.rpc('claim_expired_checkout_check',{p_user_id:owner,p_order_id:preferred}).abortSignal(abort);if(r.error)throw Error('billing_unavailable');return r.data;},
   state:invoice=>providerOperationState(invoice,{merchantLogin:config.merchantLogin,password2:config.password2}),
   finish:async(owner,c,state,abort)=>{const r=await db.rpc('finish_expired_checkout_check',{p_user_id:owner,p_order_id:c.orderId,p_token:c.token,p_state:state}).abortSignal(abort);if(r.error)throw Error('billing_unavailable');},
  },userId,orderId,signal);
 };
 Deno.serve(createBillingHttp({config,reconcile,referralsEnabled:Deno.env.get('STAYSEE_REFERRALS_INSTALLED')==='1',
  createReferral:async(userId,body,signal)=>{
   const {data,error}=await db.rpc('create_referral_billing_checkout',{p_user_id:userId,p_product_id:body.productId,p_idempotency_key:body.idempotencyKey,
    p_merchant_login:config.merchantLogin,p_add_voice:body.addVoice,p_offer_hash:body.offerHash,p_recurring_text:body.recurringText,p_fiscal_text:body.fiscalText,p_quote_id:body.quoteId,p_use_bonuses:body.useBonuses,p_admissions_enabled:Deno.env.get('STAYSEE_REFERRALS_ENABLED')==='1',p_rules_version:body.referralRulesVersion??null,p_rules_hash:body.referralRulesHash??null}).abortSignal(signal);
   if(error)throw safeError(error.message);if(!data||typeof data!=='object')throw Error('billing_unavailable');return data;
  },
  recovery:async(userId,orderId,resume,signal)=>{
   if(!resume)await reconcile(userId,orderId,signal);
   const {data,error}=await db.rpc(resume?'billing_resume_snapshot':'billing_recovery_orders',{p_user_id:userId,p_order_id:orderId}).abortSignal(signal);
   if(error)throw new Error(error.message==='checkout_not_resumable'?'checkout_not_resumable':'billing_unavailable');
   return data;
  },
  authenticate:async req=>{const token=req.headers.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1];if(!token)return null;
   const {data,error}=await db.auth.getUser(token);return error||!data.user?.email?null:{id:data.user.id,email:data.user.email};},
  create:async(userId,body,signal)=>{
   const {data,error}=await db.rpc('create_billing_checkout',{p_user_id:userId,p_product_id:body.productId,p_idempotency_key:body.idempotencyKey,
    p_merchant_login:config.merchantLogin,p_add_voice:body.addVoice,p_offer_hash:body.offerHash,p_recurring_text:body.recurringText,p_fiscal_text:body.fiscalText}).abortSignal(signal);
   if(error)throw safeError(error.message);if(!data||typeof data!=='object')throw Error('billing_unavailable');return data;
  },
  manage:async(req,id,signal)=>{const userDb=createClient(url,anon,{...options,global:{...options.global,headers:{Authorization:req.headers.get('authorization')??''}}});
   const {data,error}=await (id?userDb.rpc('cancel_my_subscription',{p_subscription_id:id}):userDb.rpc('get_my_subscription')).abortSignal(signal);
   if(error)throw safeError(error.message);return data;
  },
 },route));
}
