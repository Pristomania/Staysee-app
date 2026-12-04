import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
const path=new URL('../src/lib/chatReport.ts',import.meta.url);
const lib=existsSync(path)?await import(path.href):null;
const sections='## Что повторялось\nОдна тема.\n\n## Что изменилось\nМало материала.\n\n## Что запомнилось\n- Первый пункт.\n\n## На что обратить внимание\nО чём хочется поговорить?';

test('an explicitly titled complete AI preview keeps its report sections rather than normal chat stripping',()=>{
 assert.ok(lib,'report presentation is missing');
 assert.deepEqual(lib.chatReport('ai','Предварительный обзор беседы\n\n'+sections),{title:'Предварительный обзор беседы',content:sections});
});

test('plain text, user quotes, incomplete or reordered headings do not become report cards',()=>{
 assert.ok(lib);
 for(const [sender,text] of [['user','Предварительный обзор беседы\n\n'+sections],['ai',sections],['ai','Предварительный обзор беседы\n\n## Что повторялось\nТема.'],['ai','Предварительный обзор беседы\n\n'+sections.replace('## Что повторялось','## Что запомнилось')]])assert.equal(lib.chatReport(sender,text),null);
});
