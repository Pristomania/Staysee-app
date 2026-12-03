import test from 'node:test';
import assert from 'node:assert/strict';
import * as billing from '../src/lib/billingClient';
test('standalone voice is available only on a verified paid tier; other purchase rules unchanged',()=>{
 assert.equal(typeof billing.billingProductAvailable,'function');
 for(const [product,tier,want] of [['voice60','free',false],['voice60',null,false],['voice60','basic',true],['voice60','premium',true],['pack100','free',true],['pack100',null,false],['basic','basic',false],['basic','free',true],['premium','basic',true],['premium','premium',false]] as const){
  assert.equal(billing.billingProductAvailable(product,tier),want,`${product}/${tier}`);
 }
});
