import {referralMoney as money} from './referralViewModel';
export type ReferralNotice={id:string;reason:'invited_purchase_refund';createdAt:string;reversedKopecks:number;previousPayableKopecks:number|null;payableKopecks:number|null;dueAt:string|null;paidAt:string|null;paidKopecks:number|null};
export function conditionalRenewalReady(version:string|null,hash:string|null,document:{version:string;hash:string}):boolean{
 return version!==null&&version!=='1.0'&&hash!==null&&version===document.version&&hash===document.hash;
}
export function referralNoticeText(n:ReferralNotice):string{
 const reason='После возврата покупки по вашему приглашению бонусный баланс скорректирован. Отменено баллов: '+money(n.reversedKopecks)+'.';
 if(n.paidAt!==null&&n.paidKopecks!==null)return reason+' За продление '+new Date(n.paidAt).toLocaleDateString('ru-RU',{timeZone:'Europe/Moscow'})+' списано '+money(n.paidKopecks)+' ₽.';
 if(n.payableKopecks!==null&&n.previousPayableKopecks!==null)return reason+' Стоимость следующего продления после корректировки — '+money(n.payableKopecks)+' ₽'+(n.payableKopecks!==n.previousPayableKopecks?' вместо '+money(n.previousPayableKopecks)+' ₽':'')+(n.dueAt?' · '+new Date(n.dueAt).toLocaleDateString('ru-RU',{timeZone:'Europe/Moscow'}):'')+'.';
 return reason+' Уже проведённые оплаты не меняются; дополнительных списаний нет.';
}
export function parseReferralNotices(raw:unknown):ReferralNotice[]{
 const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
 const date=(v:unknown)=>typeof v==='string'&&Number.isFinite(Date.parse(v));
 const money=(v:unknown)=>Number.isSafeInteger(v)&&Number(v)>0&&Number(v)<=1e9;
 const nullableMoney=(v:unknown)=>v===null||money(v);
 const nullableDate=(v:unknown)=>v===null||date(v);
 if(!object(raw)||Object.keys(raw).join(',')!=='rows'||!Array.isArray(raw.rows)||raw.rows.length>20)throw Error('invalid_response');
 const ids=new Set<string>();
 for(const r of raw.rows){
  if(!object(r)||Object.keys(r).sort().join(',')!=='createdAt,dueAt,id,paidAt,paidKopecks,payableKopecks,previousPayableKopecks,reason,reversedKopecks'
   ||typeof r.id!=='string'||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(r.id)||ids.has(r.id)||r.reason!=='invited_purchase_refund'
   ||!date(r.createdAt)||!money(r.reversedKopecks)||!nullableMoney(r.previousPayableKopecks)||!nullableMoney(r.payableKopecks)||!nullableMoney(r.paidKopecks)||!nullableDate(r.dueAt)||!nullableDate(r.paidAt)
   ||(r.previousPayableKopecks===null)!==(r.payableKopecks===null)||(r.paidAt===null)!==(r.paidKopecks===null))throw Error('invalid_response');
  ids.add(r.id);
 }
 return raw.rows as ReferralNotice[];
}
