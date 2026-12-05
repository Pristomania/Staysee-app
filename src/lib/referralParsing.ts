import type {ReferralQuote,ReferralWallet} from './referralTypes';
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const exact=(v:Record<string,unknown>,keys:string[])=>Object.keys(v).sort().join(',')===[...keys].sort().join(',');
const uuid=(v:unknown)=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v);
const money=(v:unknown,negative=false):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=(negative?-Number.MAX_SAFE_INTEGER:0)&&v<=Number.MAX_SAFE_INTEGER;
export function parseReferralQuote(raw:unknown):ReferralQuote{
 const promo=object(raw)&&('promoDiscountKopecks'in raw||'testRenewalMinutes'in raw||'testRecurringText'in raw);
 if(!object(raw)||!exact(raw,['id','productId','addVoice','grossKopecks','welcomeDiscountKopecks','bonusDiscountKopecks','payableKopecks','expiresAt','renewalPriceKopecks',...(promo?['promoDiscountKopecks','testRenewalMinutes','testRecurringText']:[])])
  ||!uuid(raw.id)||!['basic','premium','pack100','voice60'].includes(String(raw.productId))||typeof raw.addVoice!=='boolean'
  ||![raw.grossKopecks,raw.welcomeDiscountKopecks,raw.bonusDiscountKopecks,raw.payableKopecks].every(v=>money(v)&&v<=1_000_000_000)
  ||typeof raw.expiresAt!=='string'||!Number.isFinite(Date.parse(raw.expiresAt)))throw Error('invalid_referral_quote');
 const q=raw as unknown as ReferralQuote;
 if(promo&&(!money(q.promoDiscountKopecks)||q.promoDiscountKopecks!==Math.floor(q.grossKopecks*99/100)||q.welcomeDiscountKopecks!==0||q.bonusDiscountKopecks!==0||q.addVoice
  ||![0,10].includes(q.testRenewalMinutes as number)||typeof q.testRecurringText!=='string'||q.testRecurringText.length>4096
  ||(['basic','premium'].includes(q.productId)?!q.testRecurringText.trim()||q.renewalPriceKopecks!==q.payableKopecks:q.testRecurringText!==''||q.testRenewalMinutes!==0)))throw Error('invalid_referral_quote');
 if(q.grossKopecks<=0||q.payableKopecks<=0||q.payableKopecks!==q.grossKopecks-q.welcomeDiscountKopecks-q.bonusDiscountKopecks-(q.promoDiscountKopecks??0)
  ||q.welcomeDiscountKopecks!==0&&q.welcomeDiscountKopecks!==Math.floor(q.grossKopecks*5/100)
  ||q.bonusDiscountKopecks>Math.floor(q.grossKopecks*30/100)||q.bonusDiscountKopecks>0&&q.welcomeDiscountKopecks>0
  ||!['basic','premium'].includes(q.productId)&&q.addVoice
  ||(['basic','premium'].includes(q.productId)?!money(q.renewalPriceKopecks)||q.renewalPriceKopecks<=0||q.renewalPriceKopecks>q.grossKopecks:q.renewalPriceKopecks!==null))throw Error('invalid_referral_quote');
 return q;
}
export function parseReferralWallet(raw:unknown):ReferralWallet{
 if(!object(raw)||!exact(raw,['enabled','code','availableKopecks','pendingKopecks','reservedKopecks','invitationCount','welcomeEligible',...('testPromoAvailable'in raw?['testPromoAvailable']:[])])
  ||('testPromoAvailable'in raw&&typeof raw.testPromoAvailable!=='boolean')
  ||typeof raw.enabled!=='boolean'||typeof raw.welcomeEligible!=='boolean'||!(raw.code===null||typeof raw.code==='string'&&/^[a-f0-9]{32}$/.test(raw.code))
  ||!money(raw.availableKopecks,true)||!money(raw.pendingKopecks)||!money(raw.reservedKopecks)||!money(raw.invitationCount))throw Error('invalid_referral_wallet');
 return raw as unknown as ReferralWallet;
}
