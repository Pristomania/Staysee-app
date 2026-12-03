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

  it('shows the voices as squares with a tick on the chosen one, and keeps what is ticked however the list is put away', () => {
    const sheet = read('src/components/chat/VoiceChoiceSheet.tsx');
    assert.match(sheet, /\{active && <Check /);
    assert.match(sheet, /role="radio"/);
    assert.match(sheet, /if \(view\.kind !== 'choose' \|\| \(id === selected && kept\)\) return;/, 'a voice shown ticked but not kept is kept at a touch');
    assert.match(sheet, /closeRef\.current = \(\) => \{ keepTicked\(\); onClose\(\); \};/, 'the cross, Escape and the touch outside keep it');
    assert.match(sheet, /onClick=\{\(\) => \{ keepTicked\(\); onDone\(\); \}\}/, '«Готово» keeps it and goes on');
  });

  it('reads the answer the person pressed «Слушать» on when they close the list with «Готово»', () => {
    const chat = read('src/components/screens/ChatScreen.tsx');
    assert.match(chat, /pendingListenRef\.current = firstListenFor;/);
    assert.match(chat, /if \(messageId\) cloudVoice\.toggleListen\(messageId\);/);
    assert.match(chat, /onDone=\{finishVoiceSheet\}/);
  });

  it('tells the money of the voice from its minutes: the support button and the words, in the chat and under the answer', () => {
    const chat = read('src/components/screens/ChatScreen.tsx');
    assert.match(chat, /if \(cloudVoice\.paused\) setSupportReport\(\(state\) => \(state === 'none' \? 'offer' : state\)\);/);
    assert.match(chat, /VOICE_PAUSED_TEXT/);
    assert.match(chat, /supportNeeded: cloudVoice\.speech\.supportNeeded,/);
    assert.match(read('src/components/chat/ListenButton.tsx'), /supportNeeded \? 'Голос сейчас приостановлен\. Сообщите в поддержку\.'/);
  });

  it('keeps the money of the voice in the database: a reason after the minutes, whoever made the sound, restored by the support reset', () => {
    const sql = read('supabase/migrations/20261203120000_158_voice_cost_cap.sql');
    assert.match(sql, /v_reason := 'minutes_used';\n\s+ELSE\n/, 'the minutes are asked first');
    assert.match(sql, /IF v_voice_spent >= v_voice_cap THEN v_reason := 'voice_cost_cap'; END IF;/);
    assert.match(sql, /\(v_limits\.voice_seconds_limit \+ v_pack_used \+ v_pack_left\) \* \(0\.01 \/ 90\) \* 1\.1/, 'the seconds of the plan and of the packs, at the price of the dictation of the main host, a tenth over');
    assert.match(sql, /call_kind IN \('voice_dictation', 'voice_speech'\)\n\s+AND created_at >= greatest\(v_period_start, coalesce\(v_row\.cost_reset_at, v_period_start\)\)/, 'only the voice counts, from the support reset');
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
