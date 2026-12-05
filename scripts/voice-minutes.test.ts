import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { afterDictation, voiceMinutesLine, voiceMinutesLines, voiceNotice, voicePaused, VOICE_PAUSED_TEXT, type VoiceMinutes } from '../src/lib/voice/voiceMinutes';

const limited = (planSecondsLeft: number, packSecondsLeft = 0): VoiceMinutes => ({ unlimited: false, limitSeconds: 3600, planSecondsLeft, packSecondsLeft });

describe('the minutes of voice the person sees', () => {
  it('shows the plan’s minutes left, and the bought ones apart', () => {
    assert.equal(voiceMinutesLine(limited(2820)), 'Голос: осталось 47 из 60 минут');
    assert.equal(voiceMinutesLine(limited(0, 3600)), 'Голос: осталось 0 из 60 минут · докупленных 60');
    assert.equal(voiceMinutesLine(limited(30)), 'Голос: осталось меньше минуты из 60 минут');
    assert.equal(voiceMinutesLine(limited(61, 59)), 'Голос: осталось 1 из 60 минут · докупленных меньше минуты');
    assert.equal(voiceMinutesLine({ unlimited: true, limitSeconds: null, planSecondsLeft: null, packSecondsLeft: 0 }), 'Голос: без ограничений');
    assert.equal(voiceMinutesLine(null), null);
  });

  it('puts the bought minutes on a line of their own, only when there are some (owner, 05.12.2026)', () => {
    assert.deepEqual(voiceMinutesLines(limited(2820)), ['Голос: осталось 47 из 60 минут']);
    assert.deepEqual(voiceMinutesLines(limited(0, 3600)), ['Голос: осталось 0 из 60 минут', 'Докупленных: 60 минут']);
    assert.deepEqual(voiceMinutesLines(limited(61, 59)), ['Голос: осталось 1 из 60 минут', 'Докупленных: меньше минуты']);
    assert.deepEqual(voiceMinutesLines(limited(600, 60)), ['Голос: осталось 10 из 60 минут', 'Докупленных: 1 минута']);
    assert.deepEqual(voiceMinutesLines({ unlimited: true, limitSeconds: null, planSecondsLeft: null, packSecondsLeft: 0 }), ['Голос: без ограничений']);
    assert.deepEqual(voiceMinutesLines(null), []);
  });

  it('warns from five minutes of everything left, and says so when nothing is left', () => {
    assert.equal(voiceNotice(limited(301)), null);
    assert.equal(voiceNotice(limited(200, 200)), null, 'the bought minutes count');
    assert.deepEqual(voiceNotice(limited(300)), { kind: 'low', text: 'Остаётся 5 минут голоса. Можно докупить ещё 60 минут.' });
    assert.deepEqual(voiceNotice(limited(100, 20)), { kind: 'low', text: 'Остаётся 2 минуты голоса. Можно докупить ещё 60 минут.' });
    assert.deepEqual(voiceNotice(limited(40)), { kind: 'low', text: 'Остаётся меньше минуты голоса. Можно докупить ещё 60 минут.' });
    assert.deepEqual(voiceNotice(limited(0)), { kind: 'out', text: 'Минуты голоса закончились. Диктовка теперь распознаётся на вашем устройстве. Можно докупить ещё 60 минут.' });
    assert.equal(voiceNotice({ unlimited: true, limitSeconds: null, planSecondsLeft: null, packSecondsLeft: 0 }), null);
    assert.equal(voiceNotice(null), null);
  });

  it('knows when the money of the voice is spent before its minutes, and tells to write to support (owner, 03.12.2026)', () => {
    const status = (dictation: string | null, speech: string | null) => ({ dictation: { reason: dictation }, speech: { reason: speech } });
    assert.equal(voicePaused(status('voice_cost_cap', 'voice_cost_cap')), true);
    assert.equal(voicePaused(status('voice_cost_cap', 'not_in_plan')), true, 'the basic plan has the dictation only');
    assert.equal(voicePaused(status(null, null)), false);
    assert.equal(voicePaused(status('minutes_used', 'minutes_used')), false, 'the minutes are another matter: they can be bought');
    assert.equal(voicePaused(null), false);
    assert.match(VOICE_PAUSED_TEXT, /Сообщить в поддержку/);
    assert.doesNotMatch(VOICE_PAUSED_TEXT, /цен|рубл|₽|яндекс|cloud/i, 'no price and no provider on the screen');
  });

  it('takes a recording from the plan first, then from the bought minutes', () => {
    assert.deepEqual(afterDictation(limited(100, 600), 640), limited(40, 600));
    assert.deepEqual(afterDictation(limited(100, 600), 550), limited(0, 550));
    assert.deepEqual(afterDictation(limited(100), 0), limited(0));
    const unlimited = { unlimited: true, limitSeconds: null, planSecondsLeft: null, packSecondsLeft: 0 };
    assert.deepEqual(afterDictation(unlimited, null), unlimited);
  });
});
