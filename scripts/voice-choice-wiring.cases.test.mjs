// The choice of the voice of «Слушать» (03.12.2026) as the whole app wires it: the list, the samples kept with the app, the conversation and the plan.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { describe, it } from 'node:test';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8').replace(/\r/g, '');
const idsOf = (source) => [...source.matchAll(/id: '([a-z_]+)'/g)].map((match) => match[1]);

describe('the choice of the voice', () => {
  const ids = idsOf(read('src/lib/voiceCatalog.ts'));

  it('offers five voices, with at least two male ones', () => {
    assert.equal(ids.length, 5);
    assert.ok((read('src/lib/voiceCatalog.ts').match(/sex: 'm'/g) ?? []).length >= 2);
  });

  it('keeps a sample of every voice with the app, small enough for a phone', () => {
    for (const id of ids) {
      const file = new URL(`../public/voice-samples/${id}.mp3`, import.meta.url);
      assert.ok(existsSync(file), `no sample for ${id}`);
      const size = statSync(file).size;
      assert.ok(size > 10_000 && size < 200_000, `${id}: ${size} bytes`);
    }
  });

  it('keeps the choice out of the cabinet: the voice belongs to a conversation', () => {
    const profile = read('src/components/screens/ProfileScreen.tsx');
    assert.doesNotMatch(profile, /VoiceChoice/);
    assert.ok(!existsSync(new URL('../src/components/VoiceChoicePanel.tsx', import.meta.url)), 'the old panel of the cabinet is gone');
  });

  it('asks at the first «Слушать» of a conversation, and a reading that is going on is only stopped', () => {
    const chat = read('src/components/screens/ChatScreen.tsx');
    assert.match(chat, /if \(cloudVoice\.voiceNeedsChoice && cloudVoice\.speech\.phase === 'idle'\) \{\n\s+setFirstListenFor\(msg\.id\);\n\s+return;/);
    assert.match(chat, /\{firstListenFor && cloudVoice\.voiceNeedsChoice && \(\n\s+<VoiceFirstListenCard/);
  });

  it('«Отложить» starts the reading inside the touch, then keeps the main voice for the conversation; «Выбрать» opens the list', () => {
    const chat = read('src/components/screens/ChatScreen.tsx');
    const later = chat.slice(chat.indexOf('onLater={() => {'), chat.indexOf('borderClass={theme.border}', chat.indexOf('onLater={() => {')));
    assert.ok(later.indexOf('cloudVoice.toggleListen(messageId)') > 0, 'reads');
    assert.ok(later.indexOf('cloudVoice.toggleListen(messageId)') < later.indexOf('cloudVoice.chooseVoice(DEFAULT_VOICE_ID)'), 'the sound starts before anything is awaited');
    const choose = chat.slice(chat.indexOf('onChoose={() => {'), chat.indexOf('onLater={() => {'));
    assert.match(choose, /setVoiceSheetOpen\(true\)/);
  });

  it('puts «Голос Стейси» in the menu of the conversation (the three dots) and next to the other buttons on a wide screen, both with a lock when locked', () => {
    const chat = read('src/components/screens/ChatScreen.tsx');
    assert.match(chat, /voice=\{voiceMenu\}/);
    assert.match(chat, /const voiceMenu = cloudVoice\.voice\.kind === 'hidden' \? undefined : \{ locked: cloudVoice\.voice\.kind === 'locked'/);
    assert.match(chat, /\{voiceMenu\.locked && <Lock /);
    const menu = read('src/components/chat/MobileChatActions.tsx');
    assert.match(menu, /\{voice && <button/);
    assert.match(menu, /\{voice\.locked && <Lock /);
  });

  it('offers the plans that cannot choose to go up, through the common locked panel', () => {
    const sheet = read('src/components/chat/VoiceChoiceSheet.tsx');
    assert.match(sheet, /view\.kind === 'locked'/);
    assert.match(sheet, /<LockedFeaturePanel hint=\{VOICE_CHOICE_COPY\.lockedHint\} \/>/);
  });

  it('forgets the question and the list when the conversation changes', () => {
    const chat = read('src/components/screens/ChatScreen.tsx');
    assert.match(chat, /setVoiceSheetOpen\(false\);\n\s+setFirstListenFor\(null\);\n\s+\}, \[currentConversation\?\.id\]\);/);
  });

  it('gives the choice to the premium plan only, in the app and on the server', () => {
    for (const file of ['src/lib/plans.ts', 'supabase/functions/_shared/plans.ts']) {
      const plans = read(file);
      assert.match(plans, /voiceChoice/, file);
      const premium = plans.slice(plans.indexOf("premium:"), plans.length);
      assert.match(premium, /voiceChoice: true/, `${file}: premium`);
      const before = plans.slice(0, plans.indexOf("premium:"));
      assert.doesNotMatch(before.slice(before.indexOf('features: {')), /voiceChoice: true/, `${file}: free and basic`);
    }
  });
});
