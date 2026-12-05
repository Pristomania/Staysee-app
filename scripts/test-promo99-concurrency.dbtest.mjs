// Two real PostgreSQL backends; installed image only, network=none, no host mounts.
import assert from 'node:assert/strict';
import {execFileSync,spawn} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {referralDatabase,uid} from './lib/referral-test-db.mjs';
const name='staysee-promo99-qa-'+process.pid,image='public.ecr.aws/supabase/postgres:17.6.1.121';
const migration=readFileSync(new URL('../supabase/migrations/20261205050100_179_test_promo99.sql',import.meta.url),'utf8');
const recorded=[],literal=v=>v===null?'NULL':`'${String(v).replaceAll("'","''")}'`;
await referralDatabase({exec:async sql=>{recorded.push(sql+';');},query:async(sql,args=[])=>{recorded.push(sql.replace(/\$(\d+)/g,(_,n)=>literal(args[+n-1]))+';');return {rows:[]};}});
const args=['exec','-i','--user','postgres',name,'psql','-h','/tmp','-U','postgres','-d','postgres','-qAt','-v','ON_ERROR_STOP=1'];
const psql=sql=>execFileSync('docker',args,{input:sql,encoding:'utf8',timeout:15000}).trim();
function session(label){
 const child=spawn('docker',args,{stdio:['pipe','pipe','pipe']});let out='',error='';child.stdout.on('data',d=>out+=d);child.stderr.on('data',d=>error+=d);
 const done=new Promise((resolve,reject)=>{child.on('error',reject);child.on('close',code=>resolve({code,out,error}));});
 child.stdin.write(`SET application_name='${label}'; SET statement_timeout='8s'; SET deadlock_timeout='100ms'; BEGIN;\n`);
 return {child,done,write:s=>child.stdin.write(s+'\n'),end:s=>child.stdin.end(s+'\n'),marker:async s=>{for(let i=0;i<100;i++){if(out.includes(s))return;await new Promise(r=>setTimeout(r,25));}assert.fail('marker not reached: '+error);}};
}
test('revocation and initial signed callback overlap without grant/subscription deadlock',async()=>{
 let created=false,id;
 try{
  execFileSync('docker',['image','inspect',image],{stdio:'ignore',timeout:10000});
  id=execFileSync('docker',['run','-d','--name',name,'--label','io.staysee.qa=test-promo99','--network','none','--memory','512m','--user','postgres','--entrypoint','/bin/sh',image,'-c',"initdb -D /tmp/promo99-db --auth=trust && exec postgres -D /tmp/promo99-db -c shared_preload_libraries='' -c unix_socket_directories=/tmp -c listen_addresses='' -c max_connections=10 -c shared_buffers=16MB"],{encoding:'utf8',timeout:30000}).trim();created=true;
  for(let i=0;i<80;i++){try{psql('SELECT 1');break;}catch{if(i===79)throw Error('isolated PostgreSQL not ready');await new Promise(r=>setTimeout(r,100));}}
  psql(recorded.join('\n')+'\n'+migration);
  psql(`UPDATE referral_settings SET enabled=true; INSERT INTO billing_test_promo_grants(user_id,code_hash,enabled,expires_at) VALUES('${uid}',encode(sha256(convert_to('FICTIONAL-DAY-TEST99','UTF8')),'hex'),true,clock_timestamp()+interval '1 day'); CREATE TABLE fixture_state(k text PRIMARY KEY,v jsonb); INSERT INTO fixture_state VALUES('q',quote_test_promo_checkout('${uid}','basic',false,false,'FICTIONAL-DAY-TEST99')); INSERT INTO fixture_state SELECT 'o',create_referral_billing_checkout('${uid}','basic','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','StaySee_AI',false,(SELECT offer_hash FROM billing_terms_versions LIMIT 1),(SELECT v->>'testRecurringText' FROM fixture_state WHERE k='q'),(SELECT fiscal_text FROM billing_terms_versions LIMIT 1),(SELECT (v->>'id')::uuid FROM fixture_state WHERE k='q'),false);`);
  const order=JSON.parse(psql("SELECT v FROM fixture_state WHERE k='o'"));
  if(process.env.PROMO_QA_REPRO_OLD_LOCK_ORDER==='1'){
   // Reproduce the reviewed former callback's concrete lock order, not a production change.
   psql(`CREATE OR REPLACE FUNCTION confirm_billing_live_order(p_order_id uuid,p_amount_kopecks integer) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$ DECLARE result jsonb; BEGIN result:=public.billing_confirm_pre_test_promo(p_order_id,p_amount_kopecks); PERFORM g.id FROM public.billing_test_promo_grants g JOIN public.billing_test_promo_subscriptions t ON t.grant_id=g.id JOIN public.billing_checkout_details d ON d.subscription_id=t.subscription_id WHERE d.order_id=p_order_id FOR UPDATE OF g; RETURN result; END $$;`);
  }
  const operator=session('promo99-operator-'+process.pid),callback=session('promo99-callback-'+process.pid);
  operator.write(`SELECT id FROM billing_test_promo_grants WHERE user_id='${uid}' FOR UPDATE; SELECT 'GRANT_LOCKED';`);await operator.marker('GRANT_LOCKED');
  callback.end(`SELECT confirm_billing_live_order('${order.id}',2490); COMMIT;`);
  let waiting=false;
  for(let n=0;n<100;n++){waiting=psql(`SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE application_name='promo99-callback-${process.pid}' AND wait_event_type='Lock');`)==='t';if(waiting)break;await new Promise(r=>setTimeout(r,25));}
  assert.ok(waiting,'callback really overlaps the held grant row');
  operator.end(`UPDATE billing_test_promo_grants SET enabled=false WHERE user_id='${uid}'; COMMIT;`);
  const results=await Promise.all([operator.done,callback.done]);
  for(const r of results){assert.equal(r.code,0,r.error);assert.doesNotMatch(r.error,/deadlock|timeout/i);}
  assert.equal(psql(`SELECT status FROM billing_live_orders WHERE id='${order.id}'`),'applied');
  assert.equal(psql(`SELECT auto_renew FROM billing_subscriptions WHERE last_order_id='${order.id}'`),'f');
 }finally{
  if(created){assert.match(id,/^[a-f0-9]{64}$/);assert.equal(execFileSync('docker',['inspect','--format','{{index .Config.Labels "io.staysee.qa"}}',id],{encoding:'utf8'}).trim(),'test-promo99');execFileSync('docker',['rm','--force','--volumes',id],{stdio:'ignore',timeout:15000});}
 }
});
