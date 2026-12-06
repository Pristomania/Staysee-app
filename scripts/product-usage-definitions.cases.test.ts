import assert from 'node:assert/strict';
import test from 'node:test';
import { usageControlEvent } from '../src/lib/productUsage/client';
import { USAGE_ACTIONS, usageActionScreens } from '../supabase/functions/_shared/productUsageCatalog';

test('send and locked send resolve to distinct semantic actions on chat only', () => {
  assert.deepEqual(usageControlEvent('chat', 'chat.send.click', 'click'), {screen:'chat', action:'chat.send.click', outcome:'click'});
  assert.equal(usageControlEvent('main', 'chat.send.click', 'click'), null);
  assert.equal(USAGE_ACTIONS['chat.send.click'], 'Чат · Нажать «Отправить»');
  assert.deepEqual(usageActionScreens('chat.send.blocked'), ['chat']);
});

test('legacy positional send annotation is not presented as a verified note action', () => {
  assert.match(USAGE_ACTIONS['ChatScreen.button.20'], /историческая/i);
  assert.doesNotMatch(USAGE_ACTIONS['ChatScreen.button.20'], /Записать заметку/);
});
