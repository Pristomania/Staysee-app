import assert from 'node:assert/strict';
import test from 'node:test';
import {spawnSync} from 'node:child_process';
import {USAGE_ACTIONS} from '../supabase/functions/_shared/productUsageCatalog';
import {readFileSync} from 'node:fs';
test('every currently annotated user control has a static label; PIN digits are never annotated',()=>{
 const result=spawnSync(process.execPath,['scripts/product-usage-inventory.mjs'],{encoding:'utf8'});assert.equal(result.status,0);
 const rows=JSON.parse(result.stdout) as {file:string;controls:{id:string;annotated:boolean}[]}[];
 const allowedUnannotated = new Set(['src/App.tsx:App.button.1','src/App.tsx:App.button.2',
   'src/components/appLock/CodePad.tsx:CodePad.button.1','src/components/appLock/CodePad.tsx:CodePad.button.2','src/components/appLock/CodePad.tsx:CodePad.button.3']);
 assert.deepEqual(rows.flatMap(f=>f.controls.filter(c=>!c.annotated&&!allowedUnannotated.has(`${f.file}:${c.id}`)).map(c=>`${f.file}:${c.id}`)), []);
 const missing=rows.flatMap(f=>f.controls.filter(c=>c.annotated&&!c.id.startsWith('manual.')&&!USAGE_ACTIONS[c.id]).map(c=>c.id));
 assert.deepEqual(missing,[]);
 assert.doesNotMatch(readFileSync('src/components/appLock/CodePad.tsx','utf8'),/data-usage-id/);
 for(const name of ['BillingPackCard','BillingPaymentPanel','SubscriptionApprovalCards','SubscriptionCancelAction'])assert.ok(rows.some(f=>f.file.endsWith('/'+name+'.tsx')&&f.controls.every(c=>c.annotated)));
 for(const [file,screen] of [['src/components/appLock/AppLockGate.tsx','app-lock'],['src/components/ConversationAccessGate.tsx','access-gate']])assert.ok(readFileSync(file,'utf8').includes('data-usage-screen="'+screen+'"'));
});
