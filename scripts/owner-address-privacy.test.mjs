import assert from 'node:assert/strict';
import {test} from 'node:test';
import {buildAll, buildVersionedPages} from './build-site-pages.mjs';
import {readFileSync,readdirSync} from 'node:fs';

test('newly generated public pages omit the owner home address but retain business identification',()=>{
  for(const [name,html] of Object.entries({...buildAll(),...buildVersionedPages()})){
    assert.equal(/600022|Дуброва/u.test(html),false,name+' exposes the owner home address');
    assert.ok(html.includes('332709365323'),name+' must identify the business');
    assert.ok(html.includes('321332800043821'),name+' must identify the business registration');
    assert.ok(html.includes('Staysee_ai@mail.ru'),name+' must retain the contact channel');
  }
});

test('written historical HTML and generated application documents contain no owner home address',()=>{
 const directory=new URL('../site-pages/',import.meta.url);
 const files=readdirSync(directory).filter(name=>name.endsWith('.html')).map(name=>new URL(name,directory));
 files.push(new URL('../src/content/legal/offer.ts',import.meta.url),new URL('../src/content/legal/privacy.ts',import.meta.url),new URL('../src/content/legal/consent.ts',import.meta.url));
 assert.ok(files.length>10,'must cover archives, not only canonical pages');
 for(const path of files)assert.equal(/600022|Дуброва/u.test(readFileSync(path,'utf8')),false,path.pathname+' exposes owner home address');
});
