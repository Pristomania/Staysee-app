import {createClient} from 'npm:@supabase/supabase-js@2.107.0';
import {createReferralHttp} from '../_shared/referralHttp.ts';
const url=Deno.env.get('SUPABASE_URL')??'',service=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')??'',anon=Deno.env.get('SUPABASE_ANON_KEY')??'';
const options={auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}};
const db=createClient(url||'https://unconfigured.invalid',service||'unconfigured',options);
const admissions=Deno.env.get('STAYSEE_REFERRALS_ENABLED')==='1';
Deno.serve(createReferralHttp({enabled:!!url&&!!service&&!!anon&&Deno.env.get('STAYSEE_REFERRALS_INSTALLED')==='1',admissionsEnabled:admissions,
 authenticate:async req=>{const token=req.headers.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1];if(!token)return null;const {data,error}=await db.auth.getUser(token);return error||!data.user?null:{id:data.user.id,token};},
 operate:async(user,action,params,signal)=>{
  const own=createClient(url,anon,{...options,global:{headers:{Authorization:'Bearer '+user.token}}});
  const rpc=action==='wallet'?own.rpc('get_my_referral_wallet')
   :action==='notices'?own.rpc('get_my_referral_notices',{p_offset:params.offset,p_limit:20})
   :action==='dismiss_notice'?own.rpc('dismiss_my_referral_notice',{p_notice_id:params.noticeId})
   :action==='history'?own.rpc('get_my_referral_history',{p_offset:params.offset,p_limit:20})
   :action==='claim'?db.rpc('claim_referral_from_api',{p_user_id:user.id,p_code:params.code})
   :action==='reserve'?db.rpc('set_referral_bonus_from_api',{p_user_id:user.id,p_subscription_id:params.subscriptionId,p_enabled:params.enabled,p_expected_bonus_kopecks:params.expectedBonusKopecks,p_expected_price_kopecks:params.expectedPriceKopecks,p_expected_due_at:params.expectedDueAt,p_expected_price_revision:params.expectedPriceRevision,p_conditional_discount:params.conditionalDiscount??false,p_rules_version:params.rulesVersion??null,p_rules_hash:params.rulesHash??null})
   :action==='renewal'?own.rpc('get_my_referral_renewal',{p_subscription_id:params.subscriptionId})
   :params.promoCode?db.rpc('quote_test_promo_checkout',{p_user_id:user.id,p_product_id:params.productId,p_add_voice:params.addVoice,p_use_bonuses:params.useBonuses,p_code:params.promoCode})
   :db.rpc('quote_referral_checkout',{p_user_id:user.id,p_product_id:params.productId,p_add_voice:params.addVoice,p_use_bonuses:params.useBonuses});
  const {data,error}=await rpc.abortSignal(signal);if(error)throw Error(error.message);return action==='wallet'&&!admissions?{...data,enabled:false,welcomeEligible:false}:data;
 },
}));
