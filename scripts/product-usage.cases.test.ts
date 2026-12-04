import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { parseUsageEvent, USAGE_SCREENS, usageActionScreens } from '../src/lib/productUsage/catalog';
import { GUIDE_TOPICS, OPEN_STARTER } from '../src/lib/conversationGuide';

test('accepts guide copy without ever accepting a draft or identity', () => {
  const event = { screen: 'conversation-guide', action: 'guide.copy', outcome: 'success', topic: 'tired', example: 'rest' };
  assert.deepEqual(parseUsageEvent(event), event);
  for (const key of ['text', 'draft', 'user_id', 'email', 'url', 'conversation_id', 'error']) {
    assert.equal(parseUsageEvent({ ...event, [key]: 'private' }), null, key);
  }
});
test('every instrumented UI control is a known static event; unlock digits are deliberately excluded', () => {
  const inventory = JSON.parse(execFileSync(process.execPath, ['scripts/product-usage-inventory.mjs'], { encoding: 'utf8' })) as Array<{ file: string; controls: Array<{ id: string; annotated: boolean }> }>;
  for (const file of inventory) for (const c of file.controls) {
    if (file.file.endsWith('/CodePad.tsx') || file.file === 'src/App.tsx') { assert.equal(c.annotated, false); continue; }
    assert.equal(c.annotated, true, `${file.file}: ${c.id}`);
    if (c.id.startsWith('manual.guide.')) continue;
    assert.ok(parseUsageEvent({ screen: usageActionScreens(c.id)[0], action: c.id, outcome: 'click' }), c.id);
  }
});
test('rejects unknown screens, actions, outcomes and guide examples', () => {
  const valid = { screen: 'main', action: 'screen.view', outcome: 'view' };
  assert.deepEqual(parseUsageEvent(valid), valid);
  for (const event of [null, [], {}, { ...valid, screen: 'private' }, { ...valid, action: 'anything' }, { ...valid, outcome: 'anything' },
    { ...valid, topic: 'anything' }, { screen: 'conversation-guide', action: 'guide.copy', outcome: 'click', topic: 'tired', example: 'anything' }]) {
    assert.equal(parseUsageEvent(event), null);
  }
});
test('rejects impossible screen/action/outcome tuples rather than just known individual values', () => {
  for (const e of [{ screen: 'chat', action: 'MainScreen.button.7', outcome: 'click' },
    { screen: 'main', action: 'MainScreen.button.7', outcome: 'success' },
    { screen: 'main', action: 'MainScreen.button.7', outcome: ['click'] }]) assert.equal(parseUsageEvent(e), null);
});
test('screen views cover the public and authenticated screens without custom values', () => {
  for (const screen of ['welcome', 'greeting', 'login', 'register', 'reset-password', 'main', 'chat', 'profile', 'conversation-guide', 'memory',
    'conversation-dynamics', 'conversation-notes', 'tariffs', 'privacy', 'disclaimer', 'terms', 'policy', 'consent']) {
    assert.ok(USAGE_SCREENS[screen]);
    assert.deepEqual(parseUsageEvent({ screen, action: 'screen.view', outcome: 'view' }), { screen, action: 'screen.view', outcome: 'view' });
  }
});
test('every real guide example can be measured using only its static identifiers', () => {
  for (const topic of GUIDE_TOPICS) for (const example of topic.situations) {
    const event = { screen: 'conversation-guide', action: 'guide.copy', outcome: 'success', topic: topic.id, example: example.id };
    assert.deepEqual(parseUsageEvent(event), event);
  }
  assert.ok(parseUsageEvent({ screen: 'conversation-guide', action: 'guide.example', outcome: 'click', topic: 'open', example: OPEN_STARTER.id }));
});
