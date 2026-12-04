import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
const root=resolve(import.meta.dirname,'..');

test('payment monitor offline policy and read-only runner boundaries',()=>{
 const result=spawnSync(process.platform==='win32'?'python':'python3',['scripts/payment_monitor_test.py'],{cwd:root,encoding:'utf8'});
 assert.equal(result.status,0,result.stderr);
});

test('bundled actual checkout sources are pinned to Linux LF bytes, not Windows checkout newlines',()=>{
 const build=spawnSync(process.execPath,['scripts/build-payment-monitor.mjs'],{cwd:root,encoding:'utf8'});
 assert.equal(build.status,0,build.stderr);
 const manifest=JSON.parse(readFileSync(resolve(root,'.superpowers/payment-monitor-build/builder-manifest.json'),'utf8'));
 assert.ok(Object.keys(manifest.sources).includes('_shared/robokassaLiveCheckout.ts'));
 for(const [name,digest] of Object.entries(manifest.sources)){
  const lf=readFileSync(resolve(root,'supabase/functions',name),'utf8').replaceAll('\r\n','\n');
  assert.equal(digest,createHash('sha256').update(lf).digest('hex'),name);
 }
});

test('monitor bundle emits the actual initial checkout with signature matching decoded form fields',()=>{
 const name='StaySee AI: Стэйси тебя помнит, 30 дней';
 const receipt=JSON.stringify({sno:'usn_income',items:[{name,quantity:1,sum:2490,payment_method:'full_payment',payment_object:'service',tax:'none'}]});
 const input={snapshot:{id:'11111111-1111-4111-8111-111111111111',invoice_id:2000000000000,merchant_login:'StaySee_AI',mode:'live',product_id:'basic',product_name:name,amount_kopecks:249000,base_amount_kopecks:249000,voice_amount_kopecks:0,status:'pending',phase:'initial',add_voice:false,receipt_json:receipt,expires_at:'2099-12-11T13:00:00Z'},email:'fixture@example.invalid',config:{enabled:true,merchantLogin:'StaySee_AI',password1:'fixture-password-one',returnOrigin:'https://app.stayseeai.online'}};
 const built=spawnSync(process.execPath,['--experimental-global-webcrypto','.superpowers/payment-monitor-build/checkout-builder.mjs'],{cwd:root,input:JSON.stringify(input),encoding:'utf8'});
 assert.equal(built.status,0,built.stderr);
 const checkout=JSON.parse(built.stdout),f=Object.fromEntries(new URLSearchParams(new URLSearchParams(checkout.fields).toString()));
 assert.equal(checkout.action,'https://auth.robokassa.ru/Merchant/Index.aspx');
 assert.equal(f.PreviousInvoiceID,undefined);
 assert.equal(f.SignatureValue,createHash('sha256').update('StaySee_AI:2490.00:2000000000000:'+encodeURIComponent(receipt)+':https://app.stayseeai.online/:GET:https://app.stayseeai.online/:GET:fixture-password-one:Shp_mode=live:Shp_shop=StaySee_AI').digest('hex'));
 assert.ok(!built.stdout.includes('fixture-password-one'));
});
