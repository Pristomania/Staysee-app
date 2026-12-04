import assert from 'node:assert/strict';import test from 'node:test';
import * as report from '../supabase/functions/_shared/productUsageReport';
test('only full continuously measured retained Moscow days can be compared',()=>{
 const fn=(report as unknown as {usageCoverageDay:(m:unknown,n:number)=>string|null}).usageCoverageDay;assert.equal(typeof fn,'function');
 const now=Date.parse('2026-12-04T12:00:00Z');
 assert.equal(fn({enabled:false,started_at:null},now),null);
 assert.equal(fn({enabled:true,started_at:'2026-11-01T10:00:00Z',continuous_since:'2026-12-02T10:00:00Z'},now),'2026-12-03');
 assert.equal(fn({enabled:true,started_at:'2024-01-01T00:00:00Z',continuous_since:'2024-01-01T00:00:00Z'},now),'2025-12-05');
 assert.equal(fn({enabled:true,started_at:null,continuous_since:null},now),null);
});
