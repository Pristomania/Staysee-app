import test from 'node:test';import assert from 'node:assert/strict';import{existsSync}from'node:fs';
const path=new URL('./billingCustomerMail.ts',import.meta.url),lib=existsSync(path)?await import(path.href):null;
const row={channel:'customer_email',event:'checkout_reminder',user_id:'11111111-1111-4111-8111-111111111111',order_id:'22222222-2222-4222-8222-222222222222'};
test('revoked or completed queued reminder is acknowledged without reading email or sending',async()=>{
 assert.ok(lib);let reads=0,sends=0;
 const session={query:async(sql:string)=>{reads++;assert.match(sql,/billing_checkout_reminder_allowed/);return {rows:[{allowed:false}]};}};
 assert.equal(await lib.deliverCustomerBillingMail(row,session,async()=>{sends++;return true;}),true);assert.equal(reads,1);assert.equal(sends,0);
});
test('consent revoked after recipient lookup suppresses SMTP at the final send boundary',async()=>{
 assert.ok(lib);let checks=0,sends=0;
 const session={query:async(sql:string)=>sql.includes('reminder_allowed')?{rows:[{allowed:++checks===1}]}:{rows:[{email:'fictional@example.invalid'}]}};
 assert.equal(await lib.deliverCustomerBillingMail(row,session,async()=>{sends++;return true;}),true);assert.equal(checks,2);assert.equal(sends,0);
});
test('eligible reminder sends only fixed text, current owner email and safe order link',async()=>{
 assert.ok(lib);let sent:Record<string,string>|null=null;
 const session={query:async(sql:string)=>sql.includes('reminder_allowed')?{rows:[{allowed:true}]}:{rows:[{email:'fictional@example.invalid'}]}};
 assert.equal(await lib.deliverCustomerBillingMail({...row,content:'PRIVATE_CHAT'},session,async(mail:Record<string,string>)=>{sent=mail;return true;}),true);
 assert.equal(sent!.to,'fictional@example.invalid');assert.match(sent!.subject,/незавершённая покупка/);assert.match(sent!.text,/billing_order=/);assert.doesNotMatch(sent!.text,/PRIVATE_CHAT/);
});
