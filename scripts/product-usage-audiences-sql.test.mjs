import assert from 'node:assert/strict';
import {test} from 'node:test';
import {usageDatabase} from './lib/product-usage-v2-test-db.mjs';

test('default audience separates users from guests and technical activity before all groupings',async()=>{
 const db=await usageDatabase();try{
  await db.exec(`INSERT INTO product_usage_daily(day,screen,action,outcome,tier,device,technical,amount,users) VALUES
  (current_date,'chat','chat.copy.assistant','click','basic','phone',false,2,'{"1":2}'),
  (current_date,'chat','chat.copy.assistant','click','premium','phone',false,3,'{"1":2}'),
  (current_date,'chat','chat.copy.assistant','click','visitor','phone',false,100,'{}'),
  (current_date,'chat','chat.copy.assistant','click','basic','phone',true,200,'{"2":3}'),
  (current_date-1,'chat','chat.copy.assistant','click','free','phone',false,7,'{"1":2}'),
  (current_date-1,'chat','chat.copy.assistant','click','visitor','phone',false,110,'{}'),
  (current_date-1,'chat','chat.copy.assistant','click','premium','phone',true,220,'{"2":3}');
  INSERT INTO product_usage_daily(day,screen,action,outcome,tier,device,technical,amount,quantity) VALUES
  (current_date,'chat','server.voice.speech.seconds','success','unknown','unknown',false,0,90);`);
  const report=async f=>(await db.query('SELECT public.admin_product_usage_v2(current_date,current_date,$1) r',[JSON.stringify(f)])).rows[0].r;
  const users=await report({});
  for(const axis of ['current','tiers','timeline','total'])assert.equal(users.rows.filter(r=>r.axis===axis).reduce((n,r)=>n+Number(r.clicks),0),5,axis);
  for(const axis of ['previous','previousTiers','previousTimeline','previousTotal'])assert.equal(users.rows.filter(r=>r.axis===axis).reduce((n,r)=>n+Number(r.clicks),0),7,axis);
  assert.deepEqual(users.rows.find(r=>r.axis==='total').users,{'1':2});
  assert.equal(users.rows.find(r=>r.axis==='total').quantity,90);
  assert.ok(users.rows.some(r=>r.axis==='tiers'&&r.tier==='unknown'&&r.quantity===90));
  for(const [audience,clicks] of [['users',5],['guests',100],['technical',200],['all',305]]){
   const r=await report({audience});assert.equal(r.rows.find(x=>x.axis==='total').clicks,clicks,audience);
  }
  assert.equal((await report({include_technical:true})).rows.find(r=>r.axis==='total').clicks,305);
  assert.equal((await report({tier:'visitor'})).rows.find(r=>r.axis==='total').clicks,100);
  assert.equal((await report({audience:'technical',include_technical:false})).rows.find(r=>r.axis==='total').clicks,200);
  for(const audience of ['bogus',null,[],{},true])await assert.rejects(report({audience}),/invalid_usage_filters/);
 }finally{await db.close();}
});
