export const REFERRAL_CAPTURE_KEY='staysee:referral-invitation:v1';
type StoragePort=Pick<Storage,'getItem'|'setItem'|'removeItem'>;
export const referralMoney=(kopecks:number)=>(kopecks/100).toLocaleString('ru-RU',{maximumFractionDigits:2});
export function parseReferralMoneyInput(text:string):number{
 if(!/^-?\d{1,8}(?:[.,]\d{1,2})?$/.test(text))throw Error('invalid_money');
 const negative=text.startsWith('-'),[whole,fraction='']=text.replace('-','').replace(',','.').split('.');
 const amount=(Number(whole)*100+Number(fraction.padEnd(2,'0')))*(negative?-1:1);
 if(!Number.isSafeInteger(amount)||Math.abs(amount)>1e9)throw Error('invalid_money');return amount;
}
export function bonusSelection(priceKopecks:number,freeKopecks:number){
 if(!Number.isSafeInteger(priceKopecks)||priceKopecks<=0||priceKopecks>1e9||!Number.isSafeInteger(freeKopecks))throw Error('invalid_money');
 const bonusKopecks=Math.min(Math.max(0,freeKopecks),Math.floor(priceKopecks*30/100));return {bonusKopecks,payableKopecks:priceKopecks-bonusKopecks};
}
/** Points can be applied only when there are some to spend: a zero or a negative balance leaves the box «Применить баллы» inactive. */
export function canApplyBonuses(wallet:{availableKopecks:number}|null|undefined):boolean{return !!wallet&&wallet.availableKopecks>0;}
export function readReferralInvitation(storage:StoragePort,now=Date.now()):string|null{
 try{const raw=storage.getItem(REFERRAL_CAPTURE_KEY);if(!raw)return null;const v=JSON.parse(raw);if(!v||Object.keys(v).sort().join(',')!=='capturedAt,code'||typeof v.code!=='string'||!/^[a-f0-9]{32}$/.test(v.code)||!Number.isSafeInteger(v.capturedAt)||v.capturedAt>now||now-v.capturedAt>7*86400000){storage.removeItem(REFERRAL_CAPTURE_KEY);return null;}return v.code;}catch{return null;}
}
export function captureReferralInvitation(search:string,storage:StoragePort,now=Date.now()):void{
 try{if(readReferralInvitation(storage,now))return;const p=new URLSearchParams(search);if(p.getAll('ref').length!==1)return;const code=p.get('ref')!;if(!/^[a-f0-9]{32}$/.test(code))return;storage.setItem(REFERRAL_CAPTURE_KEY,JSON.stringify({code,capturedAt:now}));}catch{/* Storage is optional; the explicit code can still be entered in the wallet. */}
}
export function forgetReferralInvitation(storage:StoragePort):void{try{storage.removeItem(REFERRAL_CAPTURE_KEY);}catch{/* Blocked storage must never stop a registration. */}}
/** What the registration hands to the sign-up so that the database links the new account to the inviter at once (migration 176). */
export function signUpInvitationMetadata(code:string|null|undefined):{referral_code?:string}{return typeof code==='string'&&/^[a-f0-9]{32}$/.test(code)?{referral_code:code}:{};}
