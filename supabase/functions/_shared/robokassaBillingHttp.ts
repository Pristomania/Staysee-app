import {buildLiveCheckout,type LiveCheckoutConfig} from './robokassaLiveCheckout.ts';
import {validLiveResultConfig} from './robokassaLiveResult.ts';
export type BillingIdentity={id:string;email:string};
export type BillingHttpDeps={config:LiveCheckoutConfig & {password2?:string;resultEnabled?:boolean};authenticate:(r:Request)=>Promise<BillingIdentity|null>;
 create:(userId:string,body:Record<string,unknown>,signal:AbortSignal)=>Promise<Record<string,unknown>>;
 manage:(request:Request,subscriptionId:string|null,signal:AbortSignal)=>Promise<unknown>;now?:()=>number;
 referralsEnabled?:boolean;createReferral?:(userId:string,body:Record<string,unknown>,signal:AbortSignal)=>Promise<Record<string,unknown>>;
 recovery?:(userId:string,orderId:string|null,resume:boolean,signal:AbortSignal)=>Promise<unknown>;
 reconcile?:(userId:string,preferredOrder:string|null,signal:AbortSignal)=>Promise<void>};
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
class BadInput extends Error{constructor(readonly status:number){super('invalid_request');}}
async function smallBody(req:Request,signal:AbortSignal):Promise<Record<string,unknown>>{
 if(req.headers.get('content-type')?.split(';')[0].trim()!=='application/json')throw new BadInput(415);
 const reader=req.body?.getReader();if(!reader)throw new BadInput(400);
 const chunks:Uint8Array[]=[];let size=0;const cancel=()=>{void reader.cancel().catch(()=>{});};signal.addEventListener('abort',cancel,{once:true});
 try{
  for(;;){signal.throwIfAborted();const chunk=await reader.read();signal.throwIfAborted();if(chunk.done)break;size+=chunk.value.byteLength;if(size>8192)throw new BadInput(413);chunks.push(chunk.value);}
  const bytes=new Uint8Array(size);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.length;}
  const raw=new TextDecoder('utf-8',{fatal:true}).decode(bytes),body=JSON.parse(raw);
  if(!body||Array.isArray(body)||typeof body!=='object'||Object.values(body).some(v=>typeof v!=='string'&&typeof v!=='boolean'))throw new BadInput(400);
  const keys=Array.from(raw.trim().slice(1,-1).matchAll(/(?:^|,)\s*("(?:\\.|[^"\\])*")\s*:/g),m=>JSON.parse(m[1]));
  if(keys.length!==Object.keys(body).length||new Set(keys).size!==keys.length)throw new BadInput(400);
  return body;
 }catch(error){if(error instanceof BadInput)throw error;throw new BadInput(400);}
 finally{signal.removeEventListener('abort',cancel);cancel();reader.releaseLock();}
}
export function createBillingHttp(deps:BillingHttpDeps,route:'create'|'subscription'):(r:Request)=>Promise<Response>{
 return async req=>{
  const origin=req.headers.get('origin'),allowed=['https://app.stayseeai.online','https://staysee.ru'];
  const headers:Record<string,string>={'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff','vary':'Origin'};
  if(origin&&allowed.includes(origin))Object.assign(headers,{'access-control-allow-origin':origin,'access-control-allow-methods':'GET, POST, OPTIONS','access-control-allow-headers':'authorization, apikey, content-type, x-client-info, x-staysee-return-version, x-staysee-billing-version'});
  const respond=(status:number,body:unknown)=>new Response(status===204?null:JSON.stringify(body),{status,headers});
  if(origin&&!allowed.includes(origin))return respond(403,{error:'origin_not_allowed'});
  if(req.method==='OPTIONS')return respond(204,null);
  if(new URL(req.url).search)return respond(400,{error:'invalid_request'});
  const c=deps.config;
  if(route==='create'&&(!c.enabled||c.merchantLogin!=='StaySee_AI'||!c.password1?.trim()||c.password1.length>256||/[\r\n:]/.test(c.password1)
   ||(c.testPasswords??[]).includes(c.password1)||c.password1===c.password2||!validLiveResultConfig({enabled:c.resultEnabled===true,merchantLogin:c.merchantLogin,password2:c.password2??'',testPasswords:c.testPasswords})))return respond(503,{error:'payments_disabled'});
  if(req.method!=='POST'&&!(route==='subscription'&&req.method==='GET'))return respond(405,{error:'method_not_allowed'});
  const controller=new AbortController();let timer:ReturnType<typeof setTimeout>|undefined;let knownOrderId:string|undefined;
  try{
   const deadline=new Promise<never>((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(Error('timeout'));},12000);});
   return await Promise.race([deadline,(async()=>{
    const user=await deps.authenticate(req);controller.signal.throwIfAborted();
    if(!user||!uuid(user.id))return respond(401,{error:'authentication_required'});
    if(route==='subscription'&&req.method==='GET')return respond(200,await deps.manage(req,null,controller.signal));
    const body=await smallBody(req,controller.signal);
    if(route==='subscription'){
     if(body.operation==='list-checkouts'||body.operation==='resume-checkout'){
      const resume=body.operation==='resume-checkout';
      const keys=Object.keys(body).sort().join(',');
      if((keys!=='operation'&&keys!=='operation,orderId')||(resume&&!uuid(body.orderId))||('orderId'in body&&!uuid(body.orderId)))throw new BadInput(400);
      if(!deps.recovery)return respond(503,{error:'recovery_unavailable'});
      if(resume&&(!c.enabled||c.merchantLogin!=='StaySee_AI'||!c.password1?.trim()||c.password1===c.password2||(c.testPasswords??[]).includes(c.password1)
       ||!validLiveResultConfig({enabled:c.resultEnabled===true,merchantLogin:c.merchantLogin,password2:c.password2??'',testPasswords:c.testPasswords})))return respond(503,{error:'payments_disabled'});
      const recovered=await deps.recovery(user.id,typeof body.orderId==='string'?body.orderId:null,resume,controller.signal);controller.signal.throwIfAborted();
      if(!resume)return respond(200,{orders:recovered});
      const value=recovered as {order:unknown;snapshot:Record<string,unknown>};
      const checkout=await buildLiveCheckout(value.snapshot,{...c,returnOrigin:origin??'https://app.stayseeai.online'},user.email,deps.now?.());
      controller.signal.throwIfAborted();return respond(200,{order:value.order,checkout});
     }
     if(Object.keys(body).join(',')!=='subscriptionId'||!uuid(body.subscriptionId))throw new BadInput(400);
     return respond(200,await deps.manage(req,body.subscriptionId,controller.signal));
    }
    const billingVersion=req.headers.get('x-staysee-billing-version');
    if(billingVersion!==null&&billingVersion!=='2')throw new BadInput(400);
    const version2=billingVersion==='2';
    const rulesPair=version2&&('referralRulesVersion'in body||'referralRulesHash'in body);
    if(rulesPair&&(typeof body.referralRulesVersion!=='string'||body.referralRulesVersion.length>20||!/^\d+\.\d+$/.test(body.referralRulesVersion)||typeof body.referralRulesHash!=='string'||!/^[a-f0-9]{64}$/.test(body.referralRulesHash)))throw new BadInput(400);
    const expectedKeys=version2?['addVoice','fiscalText','idempotencyKey','offerHash','productId','quoteId','recurringText','useBonuses',...(rulesPair?['referralRulesVersion','referralRulesHash']:[])]:['addVoice','fiscalText','idempotencyKey','offerHash','productId','recurringText'];
    if(Object.keys(body).sort().join(',')!==expectedKeys.sort().join(',')
     ||!['basic','premium','pack100','voice60'].includes(String(body.productId))||!uuid(body.idempotencyKey)||typeof body.addVoice!=='boolean'
     ||typeof body.offerHash!=='string'||!/^[a-f0-9]{64}$/.test(body.offerHash)||typeof body.recurringText!=='string'||typeof body.fiscalText!=='string'
     ||version2&&(!uuid(body.quoteId)||typeof body.useBonuses!=='boolean'))throw new BadInput(400);
    const returnVersion=req.headers.get('x-staysee-return-version');
    if(returnVersion!==null&&returnVersion!=='1')throw new BadInput(400);
    if(version2&&(!deps.referralsEnabled||!deps.createReferral))return respond(503,{error:'referrals_disabled'});
    await deps.reconcile?.(user.id,null,controller.signal);controller.signal.throwIfAborted();
    const order=await (version2?deps.createReferral!(user.id,body,controller.signal):deps.create(user.id,body,controller.signal));controller.signal.throwIfAborted();
    if(uuid(order.id))knownOrderId=order.id;
    // Frozen idempotency replay must not re-sign a money-seen or closed form.
    if(order.phase==='initial'&&deps.recovery)await deps.recovery(user.id,String(order.id),true,controller.signal);
    controller.signal.throwIfAborted();
    const checkout=await buildLiveCheckout(order,{...deps.config,returnOrigin:returnVersion==='1'?(origin??'https://app.stayseeai.online'):undefined},user.email,deps.now?.());
    return respond(200,{orderId:order.id,checkout,...(version2?{pricing:order.referral_pricing}:{})});
   })()]);
  }catch(error){
   if(error instanceof BadInput)return respond(error.status,{error:'invalid_request'});
   const reason=error instanceof Error?error.message:'';
   if(knownOrderId&&['checkout_not_resumable','expired_order'].includes(reason))return respond(409,{error:reason,orderId:knownOrderId});
   if(['checkout_pending','test_promo_unavailable','idempotency_conflict','monthly_order_pending','consent_mismatch','monthly_plan_not_purchasable','terms_not_effective','expired_order','subscription_not_found','voice_pack_needs_plan','renewal_not_resolved','referral_quote_changed','referral_quote_invalid','referral_first_order_pending','referral_client_update_required','referrals_disabled','referral_rules_not_ready'].includes(reason))return respond(409,{error:reason});
   if(reason==='checkout_not_resumable')return respond(409,{error:reason});
   if(reason==='too_many_orders')return respond(429,{error:reason});
   return respond(503,{error:'temporarily_unavailable'});
  }finally{clearTimeout(timer);controller.abort();}
 };
}
