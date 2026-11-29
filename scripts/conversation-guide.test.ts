import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GUIDE_TOPICS, guideReducer, initialGuideState } from '../src/lib/conversationGuide';

test('positive situations are discoverable between the first and second halves of themes', () => {
  const ids = GUIDE_TOPICS.map(topic => topic.id);
  assert.equal(ids.indexOf('everyday'), 6);
  assert.equal(ids[5], 'loneliness');
  assert.equal(ids[7], 'parents');
  assert.ok(GUIDE_TOPICS.every(topic => topic.situations.every(s => s.prompt.trim() && s.label.trim())));
  const situationIds = GUIDE_TOPICS.flatMap(t => t.situations.map(s => s.id));
  assert.equal(new Set(situationIds).size, situationIds.length);
});

test('editing a starter survives back and reselect without leaking into another situation', () => {
  let state = guideReducer(initialGuideState, { type: 'select', id: 'rest' });
  state = guideReducer(state, { type: 'edit', text: 'Мои собственные слова' });
  state = guideReducer(state, { type: 'back' });
  assert.equal(state.selectedId, null);
  state = guideReducer(state, { type: 'select', id: 'news' });
  assert.equal(state.drafts.news, undefined);
  state = guideReducer(state, { type: 'select', id: 'rest' });
  assert.equal(state.drafts.rest, 'Мои собственные слова');
});

test('empty edits remain empty and editing without a selection does not create a draft', () => {
  assert.deepEqual(guideReducer(initialGuideState, { type: 'edit', text: 'ignored' }), initialGuideState);
  let state = guideReducer(initialGuideState, { type: 'select', id: 'rest' });
  state = guideReducer(state, { type: 'edit', text: '' });
  assert.equal(state.drafts.rest, '');
});
