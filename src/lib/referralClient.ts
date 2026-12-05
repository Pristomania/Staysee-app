import {parseReferralQuote,parseReferralWallet} from './referralParsing';
import type {BillingSession,BillingProduct} from './billingClient';
import {parseReferralNotices} from './referralNotices';
export {parseReferralQuote,parseReferralWallet};
export type ReferralRenewal={subscriptionId:string;priceKopecks:number;priceRevision:number;reservedKopecks:number;payableKopecks:number|null;selected:boolean;nextChargeAt:string|null;requiresReconsent:boolean;conditionalRulesVersion:string|null;conditionalRulesHash:string|null};
export type ReferralHistoryRow={id:string;kind:string;availableDeltaKopecks:number;pendingDeltaKopecks:number;reservedDeltaKopecks:number;createdAt:string};
const uuid=(v:unknown)=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v);
export function createReferralApi(options:{baseUrl:string;anonKey:string;userId:string;session:()=>Promise<BillingSession>;fetch?:typeof fetch;timeoutMs?:number}){
 const base=new URL(options.baseUrl);if(base.protocol!=='https:'||base.username||base.password||base.search||base.hash||!uuid(options.userId))throw Error('invalid_api_config');
 const request=async(body:Record<string,unknown>|null,signal:AbortSignal):Promise<unknown>=>{
  const abort=new AbortController(),cancel=()=>abort.abort();signal.addEventListener('abort',cancel,{once:true});if(signal.aborted)abort.abort();
  let timer:ReturnType<typeof setTimeout>|undefined;
  const work=async()=>{
   const before=await options.session();abort.signal.throwIfAborted();if(!before||before.userId!==options.userId||!before.token.trim())throw Error('session_changed');
   const res=await (options.fetch??fetch)(base.href.replace(/\/$/,'')+'/functions/v1/robokassa-referral',{method:body?'POST':'GET',signal:abort.signal,credentials:'omit',cache:'no-store',redirect:'error',headers:{apikey:options.anonKey,Authorization:'Bearer '+before.token,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});
   const reader=res.body?.getReader();if(!reader)throw Error('invalid_response');let size=0;const chunks:Uint8Array[]=[];
   try{for(;;){abort.signal.throwIfAborted();const part=await reader.read();if(part.done)break;size+=part.value.byteLength;if(size>32768){await reader.cancel();throw Error('invalid_response');}chunks.push(part.value);}}finally{reader.releaseLock();}
   const bytes=new Uint8Array(size);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.length;}
   const value=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));const after=await options.session();abort.signal.throwIfAborted();
   if(!after||after.userId!==options.userId||after.token!==before.token)throw Error('session_changed');
   if(!res.ok)throw Error('referral_unavailable');return value;
  };
  try{return await Promise.race([work(),new Promise<never>((_,reject)=>{timer=setTimeout(()=>{abort.abort();reject(Error('timeout'));},options.timeoutMs??15000);const fail=()=>reject(Error('cancelled'));abort.signal.addEventListener('abort',fail,{once:true});if(abort.signal.aborted)fail();})]);}
  finally{clearTimeout(timer);signal.removeEventListener('abort',cancel);abort.abort();}
 };
 return {
  wallet:async(signal:AbortSignal)=>parseReferralWallet(await request(null,signal)),
  notices:async(offset:number,signal:AbortSignal)=>{if(!Number.isSafeInteger(offset)||offset<0||offset>10000)throw Error('invalid_request');return parseReferralNotices(await request({action:'notices',offset},signal));},
  dismissNotice:async(noticeId:string,signal:AbortSignal)=>{if(!uuid(noticeId))throw Error('invalid_request');const v=await request({action:'dismiss_notice',noticeId},signal) as Record<string,unknown>;if(!v||Object.keys(v).join(',')!=='dismissed'||v.dismissed!==true)throw Error('dismissal_not_confirmed');return true;},
  async history(offset:number,signal:AbortSignal):Promise<ReferralHistoryRow[]>{
   const raw=await request({action:'history',offset},signal) as {rows:ReferralHistoryRow[]};
   if(!raw||Object.keys(raw).join(',')!=='rows'||!Array.isArray(raw.rows)||raw.rows.length>20)throw Error('invalid_response');
   for(const r of raw.rows){if(!r||Object.keys(r).sort().join(',')!=='availableDeltaKopecks,createdAt,id,kind,pendingDeltaKopecks,reservedDeltaKopecks'||!/^[a-f0-9]{32}$/.test(r.id)||!['pending','mature','reserve','release','spend','refund','adjustment','service_cover','reserve_correction'].includes(r.kind)||![r.availableDeltaKopecks,r.pendingDeltaKopecks,r.reservedDeltaKopecks].every(Number.isSafeInteger)||!Number.isFinite(Date.parse(r.createdAt)))throw Error('invalid_response');}return raw.rows;
  },
  async claim(code:string,signal:AbortSignal){if(!/^[a-f0-9]{32}$/.test(code))throw Error('invalid_code');const v=await request({action:'claim',code},signal) as Record<string,unknown>;if(!v||Object.keys(v).sort().join(',')!=='claimed,duplicate'||v.claimed!==true||typeof v.duplicate!=='boolean')throw Error('invalid_response');return true;},
  async quote(cart:{productId:BillingProduct;addVoice:boolean},useBonuses:boolean,signal:AbortSignal,promoCode?:string){
   if(promoCode!==undefined&&(!/^[A-Z0-9-]{8,64}$/i.test(promoCode)||useBonuses||cart.addVoice))throw Error('invalid_request');
   return parseReferralQuote(await request({action:'quote',productId:cart.productId,addVoice:cart.addVoice,useBonuses,...(promoCode?{promoCode}:{})},signal));
  },
  async renewal(subscriptionId:string,signal:AbortSignal):Promise<ReferralRenewal>{
   const v=await request({action:'renewal',subscriptionId},signal) as ReferralRenewal;
   if(!v||Object.keys(v).sort().join(',')!=='conditionalRulesHash,conditionalRulesVersion,nextChargeAt,payableKopecks,priceKopecks,priceRevision,requiresReconsent,reservedKopecks,selected,subscriptionId'||v.subscriptionId!==subscriptionId||typeof v.selected!=='boolean'||typeof v.requiresReconsent!=='boolean'||!Number.isSafeInteger(v.priceRevision)||v.priceRevision<1
    ||!(v.conditionalRulesVersion===null||typeof v.conditionalRulesVersion==='string'&&/^\d+\.\d+$/.test(v.conditionalRulesVersion))||!(v.conditionalRulesHash===null||typeof v.conditionalRulesHash==='string'&&/^[a-f0-9]{64}$/.test(v.conditionalRulesHash))
    ||![v.priceKopecks,v.reservedKopecks].every(n=>Number.isSafeInteger(n)&&n>=0&&n<=1e9)||v.priceKopecks<=0||v.selected!==(v.reservedKopecks>0)||!(v.nextChargeAt===null||typeof v.nextChargeAt==='string'&&Number.isFinite(Date.parse(v.nextChargeAt)))
    ||(v.requiresReconsent?v.payableKopecks!==null:!Number.isSafeInteger(v.payableKopecks)||v.payableKopecks!<=0||v.priceKopecks-v.reservedKopecks!==v.payableKopecks||v.reservedKopecks>Math.floor(v.priceKopecks*30/100)))throw Error('invalid_response');return v;
  },
  async reserveRenewal(subscriptionId:string,enabled:boolean,expectedBonusKopecks:number,signal:AbortSignal,expected:ReferralRenewal){if(!uuid(subscriptionId)||!expected||expected.subscriptionId!==subscriptionId||!expected.nextChargeAt||!Number.isSafeInteger(expectedBonusKopecks)||expectedBonusKopecks<0||expectedBonusKopecks>1e9)throw Error('invalid_request');const v=await request({action:'reserve',subscriptionId,enabled,expectedBonusKopecks,expectedPriceKopecks:expected.priceKopecks,expectedDueAt:expected.nextChargeAt,expectedPriceRevision:expected.priceRevision,...(enabled?{conditionalDiscount:true,rulesVersion:expected.conditionalRulesVersion,rulesHash:expected.conditionalRulesHash}:{})},signal) as Record<string,unknown>;if(!v||Object.keys(v).join(',')!=='reservedKopecks'||v.reservedKopecks!==(enabled?expectedBonusKopecks:0))throw Error('invalid_response');return true;},
 };
}
