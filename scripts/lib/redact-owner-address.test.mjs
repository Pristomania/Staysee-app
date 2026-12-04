import assert from 'node:assert/strict';
import {test} from 'node:test';
import {redactOwnerAddress} from './redact-owner-address.mjs';

test('removes owner requisites and footer address, retaining email and other clauses',()=>{
 const html='<p>Доступ 30 дней.</p><table><tr><td>ИНН</td><td>111</td></tr><tr><td>ОГРНИП</td><td>222</td></tr><tr><td><strong>Адрес</strong></td><td>123456, Fictional Street 1</td></tr><tr><td>E-mail</td><td>support@example.invalid</td></tr></table><p>ИНН 111 · ОГРНИП 222</p><p>123456, Fictional Street 1</p><p><a href="mailto:support@example.invalid">support@example.invalid</a></p>';
 const result=redactOwnerAddress(html,{inn:'111',ogrnip:'222'});
 assert.equal(result.includes('Fictional Street'),false);
 assert.ok(result.includes('<p>Доступ 30 дней.</p>'));
 assert.ok(result.includes('ИНН 111 · ОГРНИП 222'));
 assert.ok(result.includes('support@example.invalid'));
 assert.equal(redactOwnerAddress(result),result);
});

test('removes only the owner operator address, not processor addresses',()=>{
 const result=redactOwnerAddress('<p><strong>1.2. Оператор персональных данных:</strong> ИП Test, ИНН 111, ОГРНИП 222, адрес: <strong>123456, Fictional Street 1</strong> (далее — «Оператор»).</p><p>Поставщик: ООО Test (адрес: <strong>654321, Provider Street 2</strong>).</p>',{inn:'111',ogrnip:'222'});
 assert.equal(result.includes('Fictional Street'),false);
 assert.ok(result.includes('Provider Street 2'));
 assert.ok(result.includes('ОГРНИП 222'));
});

test('preserves provider address tables and a business-hours paragraph after owner IDs',()=>{
 const source='<table><tr><td>ИНН</td><td>999</td></tr><tr><td>ОГРНИП</td><td>888</td></tr><tr><td>Адрес</td><td>654321, Provider Street 2</td></tr></table><p>ИНН 111 · ОГРНИП 222</p><p>Часы работы: круглосуточно</p>';
 assert.equal(redactOwnerAddress(source,{inn:'111',ogrnip:'222'}),source);
});
