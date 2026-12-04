import assert from 'node:assert/strict';
import {test} from 'node:test';
import {quoteReferralPurchase,referralRewardKopecks} from './referralPricing.ts';

test('welcome discount is 5% of first purchase, not the renewal price',()=>{
 assert.deepEqual(quoteReferralPurchase({grossKopecks:249000,availableBonusKopecks:0,welcomeEligible:true,useBonuses:false}),
  {grossKopecks:249000,welcomeDiscountKopecks:12450,bonusDiscountKopecks:0,payableKopecks:236550});
 assert.equal(referralRewardKopecks(236550),11827);
});
test('bonus spend is capped at 30% even with enough balance',()=>{
 assert.deepEqual(quoteReferralPurchase({grossKopecks:99000,availableBonusKopecks:60000,welcomeEligible:false,useBonuses:true}),
  {grossKopecks:99000,welcomeDiscountKopecks:0,bonusDiscountKopecks:29700,payableKopecks:69300});
});
test('unchecked bonuses leave price and balance intact',()=>{
 assert.deepEqual(quoteReferralPurchase({grossKopecks:249000,availableBonusKopecks:50000,welcomeEligible:false,useBonuses:false}),
  {grossKopecks:249000,welcomeDiscountKopecks:0,bonusDiscountKopecks:0,payableKopecks:249000});
});
test('bonus spend does not exceed available positive balance',()=>{
 assert.equal(quoteReferralPurchase({grossKopecks:99000,availableBonusKopecks:12345,welcomeEligible:false,useBonuses:true}).payableKopecks,86655);
});
test('percentages floor to kopecks without float-money input',()=>{
 assert.equal(quoteReferralPurchase({grossKopecks:101,availableBonusKopecks:100,welcomeEligible:false,useBonuses:true}).bonusDiscountKopecks,30);
 assert.equal(quoteReferralPurchase({grossKopecks:101,availableBonusKopecks:0,welcomeEligible:true,useBonuses:false}).welcomeDiscountKopecks,5);
 assert.equal(referralRewardKopecks(19),0);
});
test('welcome and balance discounts cannot stack',()=>{
 assert.throws(()=>quoteReferralPurchase({grossKopecks:249000,availableBonusKopecks:50000,welcomeEligible:true,useBonuses:true}),/discounts_cannot_stack/);
});
test('invalid monetary inputs fail instead of emitting a cheaper quote',()=>{
 for(const grossKopecks of [0,-1,1.1,NaN,Infinity,1000000001,Number.MAX_SAFE_INTEGER])
  assert.throws(()=>quoteReferralPurchase({grossKopecks,availableBonusKopecks:0,welcomeEligible:false,useBonuses:false}),/invalid_money/);
 for(const availableBonusKopecks of [-1,0.5,NaN,Infinity,1000000001])
  assert.throws(()=>quoteReferralPurchase({grossKopecks:249000,availableBonusKopecks,welcomeEligible:false,useBonuses:true}),/invalid_money/);
 for(const value of [0,-1,1.1,NaN,Infinity,1000000001])assert.throws(()=>referralRewardKopecks(value),/invalid_money/);
});
test('invalid runtime flags cannot enable a discount by truthiness',()=>{
 for(const flag of [null,undefined,0,1,'true']){
  assert.throws(()=>quoteReferralPurchase({grossKopecks:249000,availableBonusKopecks:0,welcomeEligible:flag as boolean,useBonuses:false}),/invalid_discount_choice/);
  assert.throws(()=>quoteReferralPurchase({grossKopecks:249000,availableBonusKopecks:0,welcomeEligible:false,useBonuses:flag as boolean}),/invalid_discount_choice/);
 }
});
