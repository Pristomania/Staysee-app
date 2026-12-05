import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readSafetyExport,safetyExportLines} from '../src/lib/conversationSafetyExport';
import {createConversationClient} from '../src/lib/conversationAccess';
const row={conversationId:'a',status:'open' as const,revision:1,signalMessageId:'m',lastClarifyMessageId:'m',lastAssessedMessageId:'m',updatedAt:'2026-12-05T00:00:00Z'};
test('schema cache and undefined-function failures never masquerade as empty data',async()=>{
 for(const code of ['PGRST202','42883'])await assert.rejects(readSafetyExport(async()=>({data:null,error:{code}})),/export_unavailable/);
 await assert.rejects(readSafetyExport(async()=>({data:null,error:{code:'42501'}})),/export_unavailable/);
 await assert.rejects(readSafetyExport(async()=>({data:{conversationSafetyVersion:1,conversationSafety:[{...row,status:'diagnosis'}]},error:null})),/export_invalid/);
 assert.deepEqual(await readSafetyExport(async()=>({data:{conversationSafetyVersion:1,conversationSafety:[row]},error:null})),[row]);
 assert.equal(await readSafetyExport(async()=>({data:null,error:null})),undefined,'the existing legacy export explicitly returns null for a null conversation id');
});
test('download explains that the status is service context rather than a medical assessment',()=>{
 const text=safetyExportLines([row]).join('\n');assert.ok(text.includes('не медицинская оценка'));assert.ok(text.includes('требует уточнения'));assert.ok(!text.includes('open'));assert.ok(!text.includes('версия:'));assert.ok(!text.includes('Исходная реплика:'));
});

test('download uses the existing export endpoint once before migration and keeps scoped metadata after migration',async()=>{
 const id='AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA';const legacy={title:'Own',messages:[],facts:[],sharedFacts:[]};
 for(const data of [legacy,{...legacy,conversationSafetyVersion:1,conversationSafety:[{...row,conversationId:id.toLowerCase()}]}]){
  const calls:string[]=[];const client=createConversationClient(async name=>{calls.push(name);return {data,error:null};});
  const result=await client.exportOne(id);assert.deepEqual(calls,['export_my_conversation']);assert.equal(result.conversationSafety?.length,'conversationSafety' in data?1:undefined);
 }
});
