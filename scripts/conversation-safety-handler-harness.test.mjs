import assert from 'node:assert/strict';
import {test} from 'node:test';
import {safetyHandlerHarness} from './lib/safety-handler-harness.mjs';
test('real chat entry compiles under blocked outbound boundaries without opening a server or model connection',async()=>{
 const fixture=await safetyHandlerHarness({url:'http://127.0.0.1:54321',anonKey:'synthetic-anon',serviceKey:'synthetic-service'});
 try{await fixture.coldStart();assert.deepEqual(fixture.requests,[]);assert.deepEqual(fixture.forbidden,[]);}finally{await fixture.close();}
});
test('the HTTP/database harness refuses remote databases before modifying globals',async()=>{
 const before=globalThis.fetch;await assert.rejects(safetyHandlerHarness({url:'https://example.invalid',anonKey:'x',serviceKey:'x'}),/local test Supabase only/);assert.equal(globalThis.fetch,before);
});
