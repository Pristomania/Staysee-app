type Identity={id:string;token:string};
type Deps={enabled:boolean;admissionsEnabled?:boolean;authenticate:(r:Request)=>Promise<Identity|null>;operate:(user:Identity,action:string,params:Record<string,unknown>,signal:AbortSignal)=>Promise<unknown>};
const uuid=(v:unknown)=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v);
export function createReferralHttp(deps:Deps){return async(req:Request)=>{
 const origin=req.headers.get('origin'),allowed=['https://app.stayseeai.online','https://staysee.ru'];
 const headers:Record<string,string>={'content-type':'application/json','cache-control':'no-store','vary':'Origin','x-content-type-options':'nosniff'};
 if(origin&&allowed.includes(origin))Object.assign(headers,{'access-control-allow-origin':origin,'access-control-allow-methods':'GET, POST, OPTIONS','access-control-allow-headers':'authorization, apikey, content-type, x-client-info'});
 const response=(status:number,v:unknown)=>new Response(status===204?null:JSON.stringify(v),{status,headers});
 if(origin&&!allowed.includes(origin))return response(403,{error:'origin_not_allowed'});
 if(req.method==='OPTIONS')return response(204,null);
 if(!deps.enabled)return response(503,{error:'referrals_disabled'});
 if(!['GET','POST'].includes(req.method))return response(405,{error:'method_not_allowed'});
 if(new URL(req.url).search)return response(400,{error:'invalid_request'});
 const controller=new AbortController();let timer:ReturnType<typeof setTimeout>|undefined;
 try{return await Promise.race([new Promise<Response>(resolve=>{timer=setTimeout(()=>{controller.abort();resolve(response(503,{error:'temporarily_unavailable'}));},12000);}), (async()=>{
  const user=await deps.authenticate(req);controller.signal.throwIfAborted();if(!user||!uuid(user.id)||!user.token.trim())return response(401,{error:'authentication_required'});
  if(req.method==='GET')return response(200,await deps.operate(user,'wallet',{},controller.signal));
  if(req.headers.get('content-type')?.split(';')[0]!=='application/json')return response(415,{error:'invalid_request'});
  const reader=req.body?.getReader();if(!reader)return response(400,{error:'invalid_request'});let size=0;const chunks:Uint8Array[]=[];
  const cancel=()=>{void reader.cancel().catch(()=>{});};controller.signal.addEventListener('abort',cancel,{once:true});
  try{for(;;){const part=await reader.read();controller.signal.throwIfAborted();if(part.done)break;size+=part.value.byteLength;if(size>8192)return response(413,{error:'invalid_request'});chunks.push(part.value);}}finally{cancel();reader.releaseLock();controller.signal.removeEventListener('abort',cancel);}
  const bytes=new Uint8Array(size);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.length;}
  const raw=new TextDecoder('utf-8',{fatal:true}).decode(bytes),body=JSON.parse(raw);
  if(!body||typeof body!=='object'||Array.isArray(body)||Object.values(body).some(v=>!['string','number','boolean'].includes(typeof v)))return response(400,{error:'invalid_request'});
  const keys=Array.from(raw.trim().slice(1,-1).matchAll(/(?:^|,)\s*("(?:\\.|[^"\\])*")\s*:/g),m=>JSON.parse(m[1]));
  if(keys.length!==Object.keys(body).length||new Set(keys).size!==keys.length)return response(400,{error:'invalid_request'});
  const shape=Object.keys(body).sort().join(',');let valid=false;
  if(body.action==='claim')valid=shape==='action,code'&&/^[a-f0-9]{32}$/.test(body.code);
  if(body.action==='quote')valid=shape==='action,addVoice,productId,useBonuses'&&['basic','premium','pack100','voice60'].includes(body.productId)&&typeof body.addVoice==='boolean'&&typeof body.useBonuses==='boolean';
  if(body.action==='quote'&&'promoCode'in body)valid=shape==='action,addVoice,productId,promoCode,useBonuses'&&['basic','premium','pack100','voice60'].includes(body.productId)&&body.addVoice===false&&body.useBonuses===false&&typeof body.promoCode==='string'&&/^[A-Z0-9-]{8,64}$/i.test(body.promoCode);
  if(body.action==='renewal')valid=shape==='action,subscriptionId'&&uuid(body.subscriptionId);
  if(body.action==='reserve')valid=shape==='action,enabled,expectedBonusKopecks,expectedDueAt,expectedPriceKopecks,expectedPriceRevision,subscriptionId'&&uuid(body.subscriptionId)&&typeof body.enabled==='boolean'&&Number.isSafeInteger(body.expectedBonusKopecks)&&body.expectedBonusKopecks>=0&&body.expectedBonusKopecks<=1e9&&Number.isSafeInteger(body.expectedPriceKopecks)&&body.expectedPriceKopecks>0&&body.expectedPriceKopecks<=1e9&&Number.isSafeInteger(body.expectedPriceRevision)&&body.expectedPriceRevision>0&&typeof body.expectedDueAt==='string'&&Number.isFinite(Date.parse(body.expectedDueAt));
  if(body.action==='history')valid=shape==='action,offset'&&Number.isSafeInteger(body.offset)&&body.offset>=0&&body.offset<=10000;
  if(body.action==='notices')valid=shape==='action,offset'&&Number.isSafeInteger(body.offset)&&body.offset>=0&&body.offset<=10000;
  if(body.action==='dismiss_notice')valid=shape==='action,noticeId'&&uuid(body.noticeId);
  if(body.action==='reserve'&&body.enabled===true)valid=shape==='action,conditionalDiscount,enabled,expectedBonusKopecks,expectedDueAt,expectedPriceKopecks,expectedPriceRevision,rulesHash,rulesVersion,subscriptionId'
   &&body.conditionalDiscount===true&&typeof body.rulesVersion==='string'&&/^\d+\.\d+$/.test(body.rulesVersion)&&typeof body.rulesHash==='string'&&/^[a-f0-9]{64}$/.test(body.rulesHash)
   &&uuid(body.subscriptionId)&&Number.isSafeInteger(body.expectedBonusKopecks)&&body.expectedBonusKopecks>0&&body.expectedBonusKopecks<=1e9
   &&Number.isSafeInteger(body.expectedPriceKopecks)&&body.expectedPriceKopecks>0&&body.expectedPriceKopecks<=1e9&&Number.isSafeInteger(body.expectedPriceRevision)&&body.expectedPriceRevision>0&&typeof body.expectedDueAt==='string'&&Number.isFinite(Date.parse(body.expectedDueAt));
  if(!valid)return response(400,{error:'invalid_request'});
  if(deps.admissionsEnabled===false&&(body.action==='claim'||body.action==='quote'||body.action==='reserve'&&body.enabled))return response(409,{error:'referrals_disabled'});
  const result=await deps.operate(user,body.action,body,controller.signal);controller.signal.throwIfAborted();return response(200,result);
 })()]);}catch(error){const code=error instanceof Error?error.message:'';const known=['test_promo_unavailable','referrals_disabled','referral_not_eligible','invalid_referral_code','self_referral','referral_cycle','referral_already_claimed','referral_quote_changed','subscription_not_found','subscription_not_active','renewal_not_resolved','discounts_cannot_stack','too_many_quotes','referral_rules_not_ready','referral_signup_only'];return response(known.includes(code)?409:503,{error:known.includes(code)?code:'temporarily_unavailable'});}finally{clearTimeout(timer);controller.abort();}
};}
