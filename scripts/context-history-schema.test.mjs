import assert from 'node:assert/strict';
import {test} from 'node:test';
import {safetyHandlerHarness} from './lib/safety-handler-harness.mjs';
const user='11111111-1111-4111-8111-111111111111',chat='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const args={conversationId:chat,userId:user,authToken:'synthetic',supabaseUrl:'http://127.0.0.1:54321',supabaseAnonKey:'synthetic'};
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json'}});
async function fixture(code){
 const h=await safetyHandlerHarness({url:args.supabaseUrl,anonKey:'synthetic',serviceKey:'synthetic'});let historyReads=0;
 h.onDatabase(request=>{
  const url=new URL(request.url),select=url.searchParams.get('select');
  if(url.pathname.endsWith('/profiles'))return json([{legacy_memory_compat_enabled:false}]);
  if(url.pathname.endsWith('/conversations'))return json([select==='cross_memory_enabled'?{cross_memory_enabled:false}:{id:chat,metadata:{}}]);
  if(url.pathname.endsWith('/messages')){
   assert.equal(url.searchParams.get('conversation_id'),'eq.'+chat);
   if(request.method==='HEAD')return new Response(null,{headers:{'Content-Range':'0-1/2'}});
   historyReads++;
   if((code&&select.split(',').includes('role'))||code==='42501')return json({code,message:'synthetic schema/permission response'},400);
   assert.equal(url.searchParams.get('order'),'created_at.desc');assert.equal(url.searchParams.get('limit'),'40');
   return json([{id:'reply',sender:'ai',content:'SYNTHETIC_REPLY',created_at:'2026-12-05T00:01:00Z'},{id:'user',sender:'user',content:'SYNTHETIC_HISTORY',created_at:'2026-12-05T00:00:00Z'}]);
  }
  throw Error('unexpected database request in test');
 });
 await h.coldStart();return {h,reads:()=>historyReads};
}
test('real context loader supports canonical sender-only schema without losing history or changing owner/window',async()=>{
 const {h,reads}=await fixture('42703');try{const packet=await h.context(args);assert.deepEqual(packet.recentMessages.map(m=>[m.role,m.content]),[['user','SYNTHETIC_HISTORY'],['assistant','SYNTHETIC_REPLY']]);assert.equal(reads(),2);assert.deepEqual(h.forbidden,[]);}finally{await h.close();}
});
test('a permission refusal does not trigger a compatibility retry or invent history',async()=>{
 const {h,reads}=await fixture('42501');try{const packet=await h.context(args);assert.deepEqual(packet.recentMessages,[]);assert.equal(reads(),1);}finally{await h.close();}
});
test('a PostgREST missing-column response uses the same canonical history fallback',async()=>{
 const {h,reads}=await fixture('PGRST204');try{const packet=await h.context(args);assert.equal(packet.recentMessages.length,2);assert.equal(reads(),2);}finally{await h.close();}
});
test('an installation with the optional role column needs no compatibility retry',async()=>{
 const {h,reads}=await fixture(null);try{const packet=await h.context(args);assert.equal(packet.recentMessages.length,2);assert.equal(reads(),1);}finally{await h.close();}
});
