import assert from 'node:assert/strict';
import {test} from 'node:test';
import {TestBudget} from './lib/safety-test-budget.mjs';

test('reserves the full worst case before an API call and cannot exceed the inclusive cap',()=>{
 const b=new TestBudget(10);
 const id=b.reserve({inputTokenUpperBound:1000,maxOutputTokens:1000,inputRubPerMillion:1000,outputRubPerMillion:2000});
 assert.equal(b.remainingRub,7);
 assert.throws(()=>b.reserve({inputTokenUpperBound:10000,maxOutputTokens:1,inputRubPerMillion:1000,outputRubPerMillion:2000}),/budget/);
 b.settle(id,{promptTokens:100,completionTokens:200});assert.equal(b.spentRub,0.5);assert.equal(b.remainingRub,9.5);
});
test('unknown usage charges the whole reserve and duplicate settlement is rejected',()=>{
 const b=new TestBudget(10);const q={inputTokenUpperBound:1000,maxOutputTokens:1000,inputRubPerMillion:1000,outputRubPerMillion:2000};
 const id=b.reserve(q);b.settle(id,null);assert.equal(b.spentRub,3);assert.throws(()=>b.settle(id,null),/settled/);
});
test('NaN, negative rates, invalid caps and provider usage outside bounds fail closed',()=>{
 for(const n of [NaN,Infinity,-1,0])assert.throws(()=>new TestBudget(n));
 const b=new TestBudget(10);
 assert.throws(()=>b.reserve({inputTokenUpperBound:1,maxOutputTokens:1,inputRubPerMillion:-1,outputRubPerMillion:2}));
 const id=b.reserve({inputTokenUpperBound:10,maxOutputTokens:10,inputRubPerMillion:1000,outputRubPerMillion:2000});
 assert.throws(()=>b.settle(id,{promptTokens:11,completionTokens:1}),/bounds/);
 assert.ok(b.remainingRub<10,'uncertain reservation is not refunded');
});
