import test from'node:test';import assert from'node:assert/strict';import{existsSync}from'node:fs';
const file=new URL('../src/lib/checkoutEntry.ts',import.meta.url);
test('only explicit known checkout products can select a purchase preview',async()=>{
 assert.ok(existsSync(file),'missing checkout entry parser');const{readCheckoutEntry}=await import(file.href);
 for(const [query,want]of[['?checkout=basic','basic'],['?checkout=premium','premium'],['?checkout=voice60','voice60'],['?checkout=pack100','pack100'],['?checkout=https://evil.invalid',null],['?checkout=basic&checkout=premium',null],['?checkout=free',null],['?redirect=tariffs',null],['',null]])assert.equal(readCheckoutEntry(query),want);
});
test('consuming a checkout launch preserves auth callbacks but removes stale intent before recovery or signup completes',async()=>{
 const{clearCheckoutEntryUrl,readCheckoutEntry}=await import(file.href);
 const original=Object.getOwnPropertyDescriptor(globalThis,'window');
 try{for(const href of ['https://app.stayseeai.online/?checkout=basic#access_token=fictional&type=recovery','https://app.stayseeai.online/?checkout=premium&code=fictional-code#error=access_denied']){
  const location=new URL(href),state={app:'staysee',screen:'reset-password'};let replaced:string|null=null;
  Object.defineProperty(globalThis,'window',{configurable:true,value:{location,history:{state,replaceState:(next:unknown,_title:string,url:string)=>{assert.equal(next,state);replaced=url;}}}});
  clearCheckoutEntryUrl();assert.notEqual(replaced,null,'cleanup must not defer while an auth callback is present');
  const after=new URL(replaced!,location.origin);assert.equal(readCheckoutEntry(after.search),null);assert.equal(after.hash,location.hash);assert.equal(after.searchParams.get('code'),location.searchParams.get('code'));
 }}finally{if(original)Object.defineProperty(globalThis,'window',original);else Reflect.deleteProperty(globalThis,'window');}
});
test('signed-in entry opens selected preview, signed-out entry is consumed without carrying through registration; recovery wins',async()=>{
 assert.ok(existsSync(file),'missing entry routing');const{checkoutEntryDecision}=await import(file.href);
 assert.deepEqual(checkoutEntryDecision('basic',{loading:true,signedIn:true,recovery:false}),{settled:false,product:null});
 assert.deepEqual(checkoutEntryDecision('premium',{loading:false,signedIn:true,recovery:false}),{settled:true,product:'premium'});
 assert.deepEqual(checkoutEntryDecision('basic',{loading:false,signedIn:false,recovery:false}),{settled:true,product:null});
 assert.deepEqual(checkoutEntryDecision('basic',{loading:false,signedIn:true,recovery:true}),{settled:true,product:null});
});
