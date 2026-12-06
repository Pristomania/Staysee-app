import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {detectCrisisContactsInAssistantReply} from './crisisContactLog.ts';
import {prepareAiDisplayText} from './replyDisplayText.ts';

test('opening consumes exactly the existing passive logger input, without expanding it through display formatting',()=>{
 const source=readFileSync(new URL('../staysee-chat/index.ts',import.meta.url),'utf8');
 const detected=source.match(/detectCrisisContactsInAssistantReply\(([^)]+)\)/)?.[1]?.trim();
 const logged=source.slice(source.indexOf('logCrisisContactsFromAssistantReply(svc,')).match(/assistantText:\s*([^,\n]+)/)?.[1]?.trim();
 assert.ok(logged);assert.equal(detected,logged);
});

test('display formatting can join separated digits, so it is not an equivalent crisis detector input',()=>{
 const raw='Синтетическое число **1**12.';
 assert.equal(detectCrisisContactsInAssistantReply(raw).length,0);
 assert.ok(detectCrisisContactsInAssistantReply(prepareAiDisplayText(raw)).length>0);
});
