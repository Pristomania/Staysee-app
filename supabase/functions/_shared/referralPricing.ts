export type ReferralPricing = {
 grossKopecks:number;
 welcomeDiscountKopecks:number;
 bonusDiscountKopecks:number;
 payableKopecks:number;
};
const money=(value:number,allowZero=false)=>{
 if(!Number.isSafeInteger(value)||value<(allowZero?0:1)||value>1_000_000_000)throw Error('invalid_money');
 return value;
};
/** Values are integer kopecks, including bonus balances (1 point = 100 kopecks). */
export function quoteReferralPurchase(input:{grossKopecks:number;availableBonusKopecks:number;welcomeEligible:boolean;useBonuses:boolean}):ReferralPricing{
 const grossKopecks=money(input.grossKopecks),available=money(input.availableBonusKopecks,true);
 if(typeof input.welcomeEligible!=='boolean'||typeof input.useBonuses!=='boolean')throw Error('invalid_discount_choice');
 if(input.welcomeEligible&&input.useBonuses)throw Error('discounts_cannot_stack');
 const welcomeDiscountKopecks=input.welcomeEligible?Math.floor(grossKopecks*5/100):0;
 const bonusDiscountKopecks=input.useBonuses?Math.min(available,Math.floor(grossKopecks*30/100)):0;
 return {grossKopecks,welcomeDiscountKopecks,bonusDiscountKopecks,payableKopecks:grossKopecks-welcomeDiscountKopecks-bonusDiscountKopecks};
}
export function referralRewardKopecks(paidKopecks:number):number{return Math.floor(money(paidKopecks)*5/100);}
