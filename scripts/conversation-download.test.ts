import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { conversationsFileName, conversationsFileText, parseConversationExport, type ConversationExport } from '../src/lib/conversationDownload';

const fact = (memoryKey: string, claim: string, extra: Record<string, unknown> = {}) => ({
  memoryKey, kind: 'event', claim, status: 'active', sensitivity: 'normal', eventTimeStart: null, eventTimeEnd: null,
  topic: null, firstSeenAt: '2026-11-20T10:00:00+00:00', updatedAt: '2026-11-20T10:00:00+00:00', alternative: null, ...extra,
});

const raw = (extra: Record<string, unknown> = {}) => ({
  title: 'Работа и сон',
  messages: [
    { sender: 'user', content: 'Плохо сплю 😔', createdAt: '2026-11-20T10:05:00+00:00' },
    { sender: 'ai', content: 'Расскажи, что мешает?', createdAt: '2026-11-20T10:06:00+00:00' },
  ],
  facts: [fact('a', 'Плохо спит перед сменой')],
  sharedFacts: [fact('b', 'Работает ветеринаром')],
  ...extra,
});

const parsed = (extra: Record<string, unknown> = {}): ConversationExport => {
  const result = parseConversationExport(raw(extra));
  assert.ok(result);
  return result;
};

const options = { now: new Date('2026-11-29T12:00:00+00:00'), timeZone: 'Europe/Moscow' };

describe('the file of a conversation', () => {
  it('holds every message with who said it and when, emoji included', () => {
    const text = conversationsFileText([parsed()], options);
    assert.ok(text.includes('Беседа «Работа и сон»'));
    assert.ok(text.includes('20.11.2026, 13:05 · Вы\r\nПлохо сплю 😔'));
    assert.ok(text.includes('20.11.2026, 13:06 · StaySee\r\nРасскажи, что мешает?'));
    assert.ok(text.indexOf('Плохо сплю') < text.indexOf('Расскажи'));
  });

  it('holds the facts of the conversation and the facts about the person taken from it', () => {
    const text = conversationsFileText([parsed()], options);
    const own = text.indexOf('Факты памяти из этой беседы');
    const shared = text.indexOf('Факты «Обо мне», взятые из этой беседы');
    assert.ok(own > 0 && shared > own);
    assert.ok(text.indexOf('• Плохо спит перед сменой') > own);
    assert.ok(text.indexOf('• Работает ветеринаром') > shared);
  });

  it('says so when there are no messages or no facts', () => {
    const text = conversationsFileText([parsed({ messages: [], facts: [], sharedFacts: [] })], options);
    assert.ok(text.includes('Сообщений нет.'));
    assert.ok(text.includes('Фактов нет.'));
    assert.ok(!text.includes('Обо мне'), 'an empty block of shared facts is not written');
  });

  it('marks a supported guess and leaves out a guess that was never confirmed', () => {
    const text = conversationsFileText([parsed({ facts: [
      fact('g', 'Догадка с опорой', { kind: 'hypothesis', status: 'supported', alternative: 'иначе' }),
      fact('h', 'Отброшенная догадка', { kind: 'hypothesis', status: 'rejected', alternative: 'иначе' }),
    ] })], options);
    assert.ok(text.includes('• Догадка с опорой (догадка)'));
    assert.ok(!text.includes('Отброшенная'));
  });

  it('writes the pictures as their descriptions under the typed text', () => {
    const text = conversationsFileText([parsed({ messages: [
      { sender: 'user', content: 'Смотри\n[Фото 1: рыжий кот на подоконнике]', createdAt: '2026-11-20T10:05:00+00:00' },
    ] })], options);
    assert.ok(text.includes('Смотри'));
    assert.ok(text.includes('рыжий кот на подоконнике'));
  });

  it('keeps several conversations apart in one file and writes a shared fact once', () => {
    const text = conversationsFileText([parsed(), parsed({ title: '' })], options);
    assert.ok(text.includes('Беседа «Новая беседа»'));
    assert.equal(text.split('• Работает ветеринаром').length - 1, 1);
  });

  it('refuses an answer of the wrong shape, so a broken file is never taken for a saved one', () => {
    for (const bad of [null, [], {}, raw({ messages: 'x' }), raw({ messages: [{ sender: 'robot', content: 'x', createdAt: 'y' }] }), raw({ facts: [{}] })]) {
      assert.equal(parseConversationExport(bad), null);
    }
  });

  it('names the file after the conversation and the day, without signs a file system refuses', () => {
    assert.equal(conversationsFileName(['Работа: сон / «ночь»?'], options), 'StaySee — Работа сон «ночь» — 2026-11-29.txt');
    assert.equal(conversationsFileName([''], options), 'StaySee — Новая беседа — 2026-11-29.txt');
    assert.equal(conversationsFileName(['а', 'б'], options), 'StaySee — все беседы — 2026-11-29.txt');
    assert.ok(conversationsFileName(['я'.repeat(200)], options).length < 100);
  });
});
