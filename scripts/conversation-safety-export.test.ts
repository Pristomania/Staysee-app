import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readSafetyExport,safetyExportLines} from '../src/lib/conversationSafetyExport';
const row={conversationId:'a',status:'open' as const,revision:1,signalMessageId:'m',lastClarifyMessageId:'m',lastAssessedMessageId:'m',updatedAt:'2026-12-05T00:00:00Z'};
test('schema cache and undefined-function failures never masquerade as empty data',async()=>{
 for(const code of ['PGRST202','42883'])await assert.rejects(readSafetyExport(async()=>({data:null,error:{code}})),/export_unavailable/);
 await assert.rejects(readSafetyExport(async()=>({data:null,error:{code:'42501'}})),/export_unavailable/);
 await assert.rejects(readSafetyExport(async()=>({data:[{...row,status:'diagnosis'}],error:null})),/export_invalid/);
 assert.deepEqual(await readSafetyExport(async()=>({data:[row],error:null})),[row]);
});
test('download explains that the status is service context rather than a medical assessment',()=>{
 const text=safetyExportLines([row]).join('\n');assert.ok(text.includes('не медицинская оценка'));assert.ok(text.includes('a'));assert.ok(text.includes('open'));assert.ok(text.includes('m'));
});
