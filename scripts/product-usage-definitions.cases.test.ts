import assert from 'node:assert/strict';
import test from 'node:test';
import { usageControlEvent } from '../src/lib/productUsage/client';
import { USAGE_ACTIONS, USAGE_SCREENS, usageActionScreens } from '../supabase/functions/_shared/productUsageCatalog';
import {ROOM_COPY} from '../src/lib/roomCopy';
import {PUBLIC_LEGAL_LINKS} from '../src/lib/publicSite';
import {handleUsage} from '../supabase/functions/_shared/productUsage';

test('send and locked send resolve to distinct semantic actions on chat only', () => {
  assert.deepEqual(usageControlEvent('chat', 'chat.send.click', 'click'), {screen:'chat', action:'chat.send.click', outcome:'click'});
  assert.equal(usageControlEvent('main', 'chat.send.click', 'click'), null);
  assert.equal(USAGE_ACTIONS['chat.send.click'], 'Чат · Нажать «Отправить»');
  assert.deepEqual(usageActionScreens('chat.send.blocked'), ['chat']);
});
test('every real public document variant is accepted, including referral rules; access Back is not a retry',()=>{
 for(const document of Object.keys(PUBLIC_LEGAL_LINKS))assert.ok(usageControlEvent('tariffs','PublicLegalLinks.a.1','click',document),document);
 assert.ok(usageControlEvent('access-gate','access.back','click'));
 assert.equal(USAGE_ACTIONS['access.back'],'Закрытый раздел · Назад');
});
test('the published public referral rules screen is counted without making private screens public',async()=>{
 const send=(screen:string)=>new Request('https://fixture.invalid',{method:'POST',body:JSON.stringify({batch_id:'11111111-1111-4111-8111-111111111111',device:'phone',events:[{screen,action:'screen.view',outcome:'view'}]})});
 const deps={enabled:true,secret:'fixture-secret-'.repeat(4),address:'127.0.0.1',authenticate:async()=>null,store:async()=>true};
 assert.equal((await handleUsage(send('referral-rules'),deps)).status,204);
 assert.equal((await handleUsage(send('memory'),deps)).status,400);
});

test('legacy positional send annotation is not presented as a verified note action', () => {
  assert.match(USAGE_ACTIONS['ChatScreen.button.20'], /историческая/i);
  assert.doesNotMatch(USAGE_ACTIONS['ChatScreen.button.20'], /Записать заметку/);
});
test('biometrics, dictation and editing controls keep their own meaning after inserted buttons',()=>{
 for(const [screen,id,label] of [['app-lock','app.lock.biometric','Открыть отпечатком'],['app-lock','app.lock.password','Войти с паролем'],
 ['chat','voice.dictation.click','Начать голосовой ввод'],['chat','chat.answer.stop','Остановить ответ'],
 ['conversation-dynamics','dynamics.entry.save','Сохранить обзор'],['conversation-dynamics','dynamics.entry.cancel','Отменить редактирование'],
 ['memory','memory.legacy.chat.expand','Старая память беседы'],['memory','memory.scope.expand','Где использовать память']]){
  assert.ok(usageControlEvent(screen,id,'click'),id); assert.ok(USAGE_ACTIONS[id].includes(label),id);
 }
});
test('new cabinet navigation and moved tariff row remain observable after PR414',()=>{
 assert.ok(usageControlEvent('chat','ChatScreen.button.cabinet','click'));
 assert.ok(usageControlEvent('chat','MobileChatActions.button.cabinet','click'));
 assert.ok(usageControlEvent('profile','CabinetRow.button.1','click','tariffs'));
 assert.equal(USAGE_SCREENS.profile,ROOM_COPY.contextTitle);
 assert.ok(USAGE_ACTIONS['MainScreen.button.1'].toLocaleLowerCase('ru').includes(ROOM_COPY.contextTitle.toLocaleLowerCase('ru')));
});
