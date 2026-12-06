import assert from 'node:assert/strict';
import {test} from 'node:test';
import {usageCellsV2,usageCsvV2,tariffComparisonV2,primaryUsageValueV2,usageChangeV2,tariffMetricValueV2,canCompareUsageV2,isPurchaseUsageRowV2} from '../src/lib/productUsage/viewModelsV2';
import type {UsageMetricV2} from '../supabase/functions/_shared/productUsageReportV2';
const row:UsageMetricV2={key:'x',screen:'chat',action:'server.voice.speech.seconds',tier:'',period:'',source:'server',unit:'seconds',views:0,clicks:0,successes:0,errors:0,cancelled:0,blocked:0,quantity:90,users:null};
test('voice displays resource minutes instead of success counts or guessed people',()=>{
 assert.deepEqual(usageCellsV2(row),['—','—','—','—','—','1,50 мин','—','—']);
 assert.equal(usageCellsV2({...row,quantity:null})[5],'Не измеряется');
});
test('screen views are compared as views, and partial or unmeasured periods never get a fake decline',()=>{
 const screen={...row,action:'screen.view',source:'client' as const,unit:'count' as const,views:20,clicks:0};
 assert.equal(primaryUsageValueV2(screen),20);
 assert.equal(usageChangeV2(screen,{...screen,views:10},true),'+10 (100,0%)');
 assert.equal(usageChangeV2(screen,undefined,false),'Несопоставимые периоды');
 assert.equal(usageChangeV2(screen,undefined,true),'Нет базы для сравнения');
});
test('tariff comparison keeps overall and each tariff separate; missing groups are not zero',()=>{
 const result=tariffComparisonV2([row],[{...row,tier:'basic',quantity:30},{...row,tier:'premium',quantity:60}]);
 assert.equal(result[0].overall.quantity,90);assert.equal(result[0].tiers.basic.quantity,30);
 assert.equal(result[0].tiers.free,undefined);
});
test('CSV uses explicit tariff and unit columns and never a private source field',()=>{
 const csv=usageCsvV2([{...row,tier:'premium'}],{since:'2026-12-01',until:'2026-12-06'});
 assert.match(csv,/Тариф/);assert.match(csv,/Стэйси тебя знает/);assert.match(csv,/1,50 мин/);
 assert.doesNotMatch(csv,/undefined|null/);
 assert.match(csv,/Раздел/);assert.match(csv,/"chat"/);
 assert.match(csv,/Ресурс, секунды/);assert.match(csv,/"90"/);
});
test('tariff view can select completions instead of copying attempts',()=>{
 const copy={...row,action:'chat.copy.assistant',source:'client' as const,unit:'count' as const,clicks:8,successes:7,errors:1};
 assert.equal(tariffMetricValueV2(copy,'successes'),'7');assert.equal(tariffMetricValueV2(copy,'errors'),'1');
 assert.equal(tariffMetricValueV2(copy,'clicks'),'8');
});
test('a server first event never certifies client semantic coverage',()=>{
 const client={...row,action:'chat.copy.assistant',source:'client' as const,unit:'count' as const};
 const meta={enabled:true,complete:true,partial_today:false,coverage_since:'2026-01-01',v2_started_at:'2026-01-01T00:00Z',client_v2_coverage_since:null,server_v2_coverage_since:'2026-01-02'};
 assert.equal(canCompareUsageV2(client,meta,'2026-02-01'),false);
 assert.equal(canCompareUsageV2(row,meta,'2026-02-01'),true);
 assert.equal(canCompareUsageV2(client,{...meta,client_v2_coverage_since:'2026-03-01'},'2026-02-01'),false);
});
test('purchase and limit view includes both old and moved tariff entries, not only the target screen',()=>{
 assert.equal(isPurchaseUsageRowV2({...row,screen:'profile',action:'CabinetRow.button.1.tariffs'}),true);
 assert.equal(isPurchaseUsageRowV2({...row,screen:'profile',action:'ProfileScreen.button.2'}),true);
 assert.equal(isPurchaseUsageRowV2({...row,screen:'access-gate',action:'ConversationAccessGate.button.1'}),true);
 assert.equal(isPurchaseUsageRowV2({...row,action:'voice.listen.operation',blocked:1}),true);
 assert.equal(isPurchaseUsageRowV2({...row,screen:'conversation-guide',action:'guide.copy'}),false);
});
