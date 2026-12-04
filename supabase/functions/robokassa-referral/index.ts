import {createClient} from 'npm:@supabase/supabase-js@2.107.0';
import {createReferralHttp} from '../_shared/referralHttp.ts';
const url=Deno.env.get('SUPABASE_URL')??'',service=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')??'',anon=Deno.env.get('SUPABASE_ANON_KEY')??'';
const options={auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}};
const db=createClient(url||'https://unconfigured.invalid',service||'unconfigured',options);
Deno.serve(createReferralHttp({enabled:!!url&&!!service&&!!anon&&Deno.env.get('STAYSEE_REFERRALS_ENABLED')==='1',
 authenticate:async req=>{const token=req.headers.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1];if(!token)return null;const {data,error}=await db.auth.getUser(token);return error||!data.user?null:{id:data.user.id,token};},
 operate:async(user,action,params,signal)=>{
  const own=createClient(url,anon,{...options,global:{headers:{Authorization:'Bearer '+user.token}}});
  const rpc=action==='wallet'?own.rpc('get_my_referral_wallet'):action==='claim'?own.rpc('claim_referral_invitation',{p_code:params.code}):action==='reserve'?own.rpc('set_my_renewal_bonus',{p_subscription_id:params.subscriptionId,p_enabled:params.enabled,p_expected_bonus_kopecks:params.expectedBonusKopecks}):action==='renewal'?own.rpc('get_my_referral_renewal',{p_subscription_id:params.subscriptionId}):db.rpc('quote_referral_checkout',{p_user_id:user.id,p_product_id:params.productId,p_add_voice:params.addVoice,p_use_bonuses:params.useBonuses});
  const {data,error}=await rpc.abortSignal(signal);if(error)throw Error(error.message);return data;
 },
}));
