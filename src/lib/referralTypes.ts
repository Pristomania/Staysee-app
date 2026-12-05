/** Money and points share an integer kopeck unit: 100 units = 1 point = 1 RUB. */
export type ReferralPricing={grossKopecks:number;welcomeDiscountKopecks:number;bonusDiscountKopecks:number;payableKopecks:number};
export type ReferralWallet={enabled:boolean;code:string|null;availableKopecks:number;pendingKopecks:number;reservedKopecks:number;invitationCount:number;welcomeEligible:boolean;testPromoAvailable?:boolean};
export type TestPromoQuote={promoDiscountKopecks:number;testRenewalMinutes:0|10;testRecurringText:string};
export type ReferralQuote=ReferralPricing&Partial<TestPromoQuote>&{id:string;productId:'basic'|'premium'|'pack100'|'voice60';addVoice:boolean;expiresAt:string;renewalPriceKopecks:number|null};
