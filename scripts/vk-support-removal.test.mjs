import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {buildAll} from './build-site-pages.mjs';
import {loadLegalDocs} from './lib/legal-documents.mjs';

test('active documents and public contacts remove the social page but keep Mail.ru and its processor',()=>{
 const docs=loadLegalDocs();
 for(const [name,text] of Object.entries(docs))assert.doesNotMatch(text,/vk\.com|ВКонтакте/iu,name);
 assert.match(docs.consent,/ООО «ВК»[^\n]*Mail\.ru/u);
 for(const [name,html] of Object.entries(buildAll())){
  assert.doesNotMatch(html,/vk\.com|ВКонтакте/iu,name);
  assert.match(html,/mailto:Staysee_ai@mail\.ru/u,name);
  assert.match(html,/t\.me\/StaySee_AI/u,name);
 }
});

test('archived public presentation loses only social contact references, keeping the Mail.ru processor and original identity',async()=>{
 const {redactVkSupport}=await import('./lib/redact-vk-support.mjs');
 const fixture='<p>Редакция1.13</p><p>ООО «ВК» — почта Mail.ru</p><p><a href="mailto:Staysee_ai@mail.ru">Почта</a></p><p><a href="https://vk.com/staysee_ai">ВКонтакте</a></p><tr><td><strong>ВКонтакте</strong></td><td><a href="https://vk.com/staysee_ai">https://vk.com/staysee_ai</a></td></tr><p>по адресу Mail.ru, во ВКонтакте <a href="https://vk.com/staysee_ai">Стейси</a> или в Telegram</p><p>по почте, во ВКонтакте и в Telegram</p>';
 const cleaned=redactVkSupport(fixture);
 assert.doesNotMatch(cleaned,/vk\.com|ВКонтакте/iu);
 assert.match(cleaned,/Редакция1.13/u);
 assert.match(cleaned,/ООО «ВК» — почта Mail.ru/u);
 assert.match(cleaned,/mailto:Staysee_ai@mail.ru/u);
 assert.match(cleaned,/по адресу Mail.ru или в Telegram/u);
 assert.match(cleaned,/по почте и в Telegram/u);
 assert.equal(redactVkSupport(cleaned),cleaned);
 const source=readFileSync(new URL('./build-site-pages.mjs',import.meta.url),'utf8');
 assert.match(source,/redactVkSupport\(/);
});
