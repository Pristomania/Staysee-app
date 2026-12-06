import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readSafetyExport} from '../src/lib/conversationSafetyExport';
import * as safetyExport from '../src/lib/conversationSafetyExport';
import {createConversationClient} from '../src/lib/conversationAccess';
import {conversationsFileText} from '../src/lib/conversationDownload';
const row={conversationId:'a',status:'open' as const,revision:1,signalMessageId:'m',lastClarifyMessageId:'m',lastAssessedMessageId:'m',updatedAt:'2026-12-05T00:00:00Z'};
test('schema cache and undefined-function failures never masquerade as empty data',async()=>{
 for(const code of ['PGRST202','42883'])await assert.rejects(readSafetyExport(async()=>({data:null,error:{code}})),/export_unavailable/);
 await assert.rejects(readSafetyExport(async()=>({data:null,error:{code:'42501'}})),/export_unavailable/);
 await assert.rejects(readSafetyExport(async()=>({data:{conversationSafetyVersion:1,conversationSafety:[{...row,status:'diagnosis'}]},error:null})),/export_invalid/);
 assert.deepEqual(await readSafetyExport(async()=>({data:{conversationSafetyVersion:1,conversationSafety:[row]},error:null})),[row]);
 assert.equal(await readSafetyExport(async()=>({data:null,error:null})),undefined,'the existing legacy export explicitly returns null for a null conversation id');
});
// The person is never told about a mark of an acute signal (06.12.2026, her decision): the note is kept in the service data
// that a download can still carry, but no downloaded file says anything about it.
const MARK_WORDS=['не медицинская оценка','Продолжение бесед','требует уточнения','Открытого уточнения','Прежний сигнал','conversationSafety'];
test('the text file of a conversation says nothing about a safety mark',()=>{
 const text=conversationsFileText([{title:'Own',messages:[{sender:'user',content:'привет',createdAt:'2026-12-05T10:00:00Z'}],facts:[],sharedFacts:[],monthSummaries:[],trialReports:[],conversationSafety:[row]}]);
 assert.ok(text.includes('привет'),'the conversation itself is still in the file');
 for(const word of MARK_WORDS)assert.ok(!text.includes(word),`the file must not contain: ${word}`);
});
test('nothing that writes a downloaded file can print the safety note',async()=>{
 assert.ok(!('safetyExportLines' in safetyExport),'the function that wrote the note is gone');
 const {readFileSync}=await import('node:fs');
 for(const file of ['src/lib/conversationDownload.ts','src/lib/memoryV3ExportPdf.ts','src/lib/memoryV3Viewer.ts']){
  const source=readFileSync(new URL('../'+file,import.meta.url),'utf8');
  assert.ok(!source.includes('safetyExportLines'),`${file} must not write the safety note`);
 }
 // The JSON file of the memory is built from three named fields: whatever else the server sends along is not copied into it.
 const viewer=readFileSync(new URL('../src/lib/memoryV3Viewer.ts',import.meta.url),'utf8');
 const jsonWriter=viewer.slice(viewer.indexOf('export function downloadMemoryV3ExportAsJson'),viewer.indexOf('JSON.stringify(payload'));
 assert.ok(jsonWriter.includes('accountWide: data.accountWide'),'the JSON writer was found');
 assert.ok(!/afety/.test(jsonWriter),'the JSON file of the memory carries no safety field');
 const pdf=readFileSync(new URL('../src/lib/memoryV3ExportPdf.ts',import.meta.url),'utf8');
 assert.ok(!/afety/.test(pdf),'the PDF of the memory never reads the safety rows');
});

test('download uses the existing export endpoint once before migration and keeps scoped metadata after migration',async()=>{
 const id='AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA';const legacy={title:'Own',messages:[],facts:[],sharedFacts:[]};
 for(const data of [legacy,{...legacy,conversationSafetyVersion:1,conversationSafety:[{...row,conversationId:id.toLowerCase()}]}]){
  const calls:string[]=[];const client=createConversationClient(async name=>{calls.push(name);return {data,error:null};});
  const result=await client.exportOne(id);assert.deepEqual(calls,['export_my_conversation']);assert.equal(result.conversationSafety?.length,'conversationSafety' in data?1:undefined);
 }
});
