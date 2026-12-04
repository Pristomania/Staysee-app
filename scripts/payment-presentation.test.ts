import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
const path=new URL('../src/lib/paymentPresentation.ts',import.meta.url);
const lib=existsSync(path)?await import(path.href):null;

test('confirmed grants need no recheck but pending and paid-unfulfilled orders remain checkable',()=>{
 assert.ok(lib,'payment presentation is missing');
 assert.equal(lib.canCheckPayment('applied'),false);
 assert.equal(lib.canCheckPayment('pending'),true);
 assert.equal(lib.canCheckPayment('paid_unfulfilled'),true);
 assert.equal(lib.canCheckPayment(undefined),true);
});

test('a paid customer encounters upgrade before current plan, extras then free; free starts with acquaintance',()=>{
 assert.ok(lib);
 assert.deepEqual(lib.tariffSectionOrder('basic',true),['premium','basic','pack100','voice60','free']);
 assert.deepEqual(lib.tariffSectionOrder('premium',true),['premium','basic','pack100','voice60','free']);
 assert.deepEqual(lib.tariffSectionOrder('free',true),['free','basic','premium','pack100','voice60']);
 assert.deepEqual(lib.tariffSectionOrder('basic',false),['free','basic','premium','pack100','voice60']);
});
