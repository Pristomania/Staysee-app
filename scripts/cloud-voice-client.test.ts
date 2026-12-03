/** The voice through the server (Cloud.ru): the recording, the requests, dictation, and listening. */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { createWavRecorder } from '../src/lib/voice/recording.ts';
import { createVoiceClient, VoiceError, type VoiceStatus } from '../src/lib/voice/voiceClient.ts';
import { createCloudDictationAdapter, createHybridDictationAdapter } from '../src/lib/voice/cloudDictation.ts';
import { createSpeechPlayer, type PlayerAudioContext } from '../src/lib/voice/speechPlayer.ts';
import type { VoiceDictationAdapter, VoiceDictationErrorCode } from '../src/lib/voiceDictationContract.ts';
import { createVoiceDictationController } from '../src/lib/voiceDictationController.ts';

const tick = () => new Promise<void>((resolve) => setImmediate(resolve));
async function settle() { for (let i = 0; i < 10; i += 1) await tick(); }

describe('the recording', () => {
  const header = (wav: Uint8Array) => {
    const view = new DataView(wav.buffer);
    return {
      riff: String.fromCharCode(...wav.slice(0, 4)), format: view.getUint16(20, true), channels: view.getUint16(22, true),
      rate: view.getUint32(24, true), bits: view.getUint16(34, true), data: view.getUint32(40, true), first: view.getInt16(44, true),
    };
  };

  it('turns what the microphone gives into 16 kHz, one channel, 16 bits', () => {
    for (const rate of [48000, 44100, 16000, 8000]) {
      const recorder = createWavRecorder(rate);
      for (let left = rate * 2; left > 0; left -= 4096) recorder.push(new Float32Array(Math.min(4096, left)).fill(0.5));
      const wav = recorder.wav();
      const info = header(wav);
      assert.deepEqual([info.riff, info.format, info.channels, info.rate, info.bits], ['RIFF', 1, 1, 16000, 16]);
      assert.ok(Math.abs(info.data / 2 - 32000) <= 2, `${rate}: ${info.data / 2}`);
      assert.equal(info.data, wav.length - 44);
      assert.ok(Math.abs(info.first - 16384) <= 1);
      assert.ok(Math.abs(recorder.seconds() - 2) < 0.001);
    }
  });

  it('keeps loud sound inside the range', () => {
    const recorder = createWavRecorder(16000);
    recorder.push(new Float32Array([2, -2]));
    const view = new DataView(recorder.wav().buffer);
    assert.deepEqual([view.getInt16(44, true), view.getInt16(46, true)], [32767, -32767]);
  });
});

const STATUS: VoiceStatus = {
  dictation: { available: true, reason: null, remainingSeconds: null, maxRecordingSeconds: 300 },
  speech: { available: true, reason: null },
};

describe('the requests', () => {
  function client(answer: () => Response | Promise<Response>, token: string | null = 'jwt') {
    const seen: Array<{ url: string; init: RequestInit }> = [];
    const made = createVoiceClient({
      url: 'https://app.test/supabase', anonKey: 'anon', getToken: async () => token,
      fetch: (async (url: string, init: RequestInit) => { seen.push({ url, init }); return answer(); }) as typeof fetch,
    });
    return { made, seen };
  }

  it('asks the state, signed in', async () => {
    const { made, seen } = client(() => new Response(JSON.stringify(STATUS)));
    assert.deepEqual(await made.status(), STATUS);
    assert.equal(seen[0].url, 'https://app.test/supabase/functions/v1/voice?action=status');
    assert.deepEqual(seen[0].init.headers, { apikey: 'anon', Authorization: 'Bearer jwt' });
  });

  it('says nothing is known when the state cannot be had', async () => {
    for (const answer of [() => new Response('{}', { status: 500 }), () => new Response('{"dictation":1}'), () => { throw new Error('net'); }]) {
      assert.equal(await client(answer as () => Response).made.status(), null);
    }
    assert.equal(await client(() => new Response(JSON.stringify(STATUS)), null).made.status(), null, 'not signed in');
  });

  it('sends the recording with the conversation and returns the words', async () => {
    const { made, seen } = client(() => new Response('{"text":"Привет.","remainingSeconds":10}'));
    assert.deepEqual(await made.transcribe(new Uint8Array(100), 'conv-1'), { text: 'Привет.', remainingSeconds: 10 });
    assert.deepEqual(seen[0].init.headers, { apikey: 'anon', Authorization: 'Bearer jwt', 'Content-Type': 'audio/wav', 'X-Conversation-Id': 'conv-1' });
  });

  it('names the refusal, and asks once more only when the connection failed', async () => {
    let calls = 0;
    const refused = client(() => { calls += 1; return new Response('{"error":"minutes_used"}', { status: 403 }); });
    await assert.rejects(refused.made.transcribe(new Uint8Array(1), null), (e: VoiceError) => e.code === 'minutes_used');
    assert.equal(calls, 1);
    calls = 0;
    const flaky = client(() => { calls += 1; if (calls === 1) throw new TypeError('net'); return new Response('{"text":"да","remainingSeconds":null}'); });
    assert.equal((await flaky.made.transcribe(new Uint8Array(1), null)).text, 'да');
    assert.equal(calls, 2);
  });

  it('asks for the sound of a saved answer by its number', async () => {
    const { made, seen } = client(() => new Response(new Uint8Array(4)));
    const response = await made.speak('message-1', new AbortController().signal);
    assert.equal((await response.arrayBuffer()).byteLength, 4);
    assert.equal(seen[0].init.body, '{"messageId":"message-1"}');
  });
});

describe('dictation through the server', () => {
  function setup(options: { text?: string; fail?: boolean; maxSeconds?: number; denyMicrophone?: boolean } = {}) {
    const log: string[] = [];
    let post: ((event: { data: unknown }) => void) | null = null;
    const timers = new Map<number, () => void>();
    const sent: Uint8Array[] = [];
    let stopped = 0;
    const adapter = createCloudDictationAdapter({
      platform: {
        getUserMedia: async () => { if (options.denyMicrophone) throw new Error('no'); return { getTracks: () => [{ stop: () => { stopped += 1; } }] }; },
        createAudioContext: () => ({
          sampleRate: 16000, addWorkletModule: async () => {}, resume: async () => {}, close: async () => {},
          createCaptureGraph: () => {
            const port = { onmessage: null as ((event: { data: unknown }) => void) | null, close: () => {} };
            post = (event) => port.onmessage?.(event);
            return { port, disconnect: () => {} };
          },
        }),
        captureProcessorUrl: 'x',
        setTimeout: (callback) => { const id = timers.size + 1; timers.set(id, callback); return id; },
        clearTimeout: (id) => { timers.delete(id); },
      },
      maxSeconds: () => options.maxSeconds ?? 300,
      transcribe: async (wav) => { sent.push(wav); if (options.fail) throw new Error('x'); return options.text ?? 'Привет, это я.'; },
      onFailure: () => { log.push('failure'); },
    });
    const callbacks = {
      onStart: () => log.push('start'),
      onTranscript: (e: { finalText: string }) => log.push(`text ${e.finalText}`),
      onLevel: () => {},
      onError: (code: VoiceDictationErrorCode) => log.push(`error ${code}`),
      onEnd: () => log.push('end'),
    };
    const say = (seconds: number) => post?.({ data: new Float32Array(16000 * seconds).fill(0.1) });
    return { adapter, callbacks, log, say, sent, timers, stoppedTracks: () => stopped };
  }

  it('records, sends the recording after Stop, and returns the words', async () => {
    const t = setup();
    const session = await t.adapter.start(t.callbacks);
    await settle();
    t.say(2);
    session.stop();
    await settle();
    assert.deepEqual(t.log, ['start', 'text Привет, это я.', 'end']);
    assert.equal(t.sent[0].length, 44 + 2 * 32000);
    assert.equal(t.stoppedTracks(), 1, 'the microphone is released');
  });

  it('says it is listening only once the sound flows', async () => {
    const t = setup();
    await t.adapter.start(t.callbacks);
    await settle();
    assert.deepEqual(t.log, []);
    t.say(1);
    assert.deepEqual(t.log, ['start']);
    t.say(1);
    assert.deepEqual(t.log, ['start']);
  });

  it('stops by itself at the limit of the plan', async () => {
    const t = setup({ maxSeconds: 10 });
    await t.adapter.start(t.callbacks);
    await settle();
    t.say(10);
    [...t.timers.values()][0]();
    await settle();
    assert.deepEqual(t.log, ['start', 'text Привет, это я.', 'end']);
  });

  it('says that nothing was heard, for silence and for a touch of the button', async () => {
    const quiet = setup({ text: '' });
    const first = await quiet.adapter.start(quiet.callbacks);
    await settle();
    quiet.say(1);
    first.stop();
    await settle();
    assert.deepEqual(quiet.log, ['start', 'error no-speech']);
    const short = setup();
    const second = await short.adapter.start(short.callbacks);
    await settle();
    second.stop();
    await settle();
    assert.deepEqual(short.log, ['error no-speech']);
    assert.equal(short.sent.length, 0, 'nothing is sent or paid');
  });

  it('reports a failure, so that the next recording goes to the device', async () => {
    const t = setup({ fail: true });
    const session = await t.adapter.start(t.callbacks);
    await settle();
    t.say(1);
    session.stop();
    await settle();
    assert.deepEqual(t.log, ['start', 'failure', 'error cloud-failed']);
  });

  it('tells about a refused microphone', async () => {
    const t = setup({ denyMicrophone: true });
    await t.adapter.start(t.callbacks);
    await settle();
    assert.deepEqual(t.log, ['error permission-denied']);
  });

  it('says nothing once the session is thrown away, even if the words arrive later', async () => {
    const t = setup();
    const session = await t.adapter.start(t.callbacks);
    await settle();
    t.say(1);
    session.stop();
    session.dispose();
    await settle();
    assert.deepEqual(t.log, ['start']);
  });

  it('is used only when the server allows it, else the device', async () => {
    const chosen: string[] = [];
    const make = (name: string, supported = true): VoiceDictationAdapter => ({
      supported,
      start: async () => { chosen.push(name); return { stop: () => {}, dispose: () => {} }; },
    });
    let cloud = false;
    const hybrid = createHybridDictationAdapter({ cloud: make('cloud'), device: make('device', false), useCloud: () => cloud });
    assert.equal(hybrid.supported, false);
    cloud = true;
    assert.equal(hybrid.supported, true);
    await hybrid.start({} as never);
    cloud = false;
    await hybrid.start({} as never);
    assert.deepEqual(chosen, ['cloud', 'device']);
  });

  it('can be cancelled from the screen without putting words anywhere', async () => {
    const t = setup();
    const controller = createVoiceDictationController({ adapter: t.adapter });
    await controller.start('начало');
    await settle();
    t.say(1);
    controller.cancel();
    await settle();
    assert.equal(controller.getSnapshot().phase, 'idle');
    assert.equal(controller.getSnapshot().finalText, '');
    assert.equal(t.sent.length, 0);
    assert.equal(t.stoppedTracks(), 1);
  });
});

describe('listening', () => {
  function fakeContext() {
    const scheduled: Array<{ at: number; length: number; source: { onended: (() => void) | null; stopped: boolean } }> = [];
    let closed = false;
    const context: PlayerAudioContext = {
      currentTime: 0,
      destination: {},
      resume: async () => {},
      close: async () => { closed = true; },
      createBuffer: (_channels, length) => ({ length, copyToChannel: () => {} }),
      createBufferSource: () => {
        const source = { buffer: null as { length: number } | null, onended: null as (() => void) | null, stopped: false, connect: () => {}, start: (at: number) => { scheduled.push({ at, length: source.buffer!.length, source }); }, stop: () => { source.stopped = true; } };
        return source;
      },
    };
    return { context, scheduled, isClosed: () => closed };
  }
  const stream = (...sizes: number[]) => new Response(new ReadableStream({ start(c) { sizes.forEach((n) => c.enqueue(new Uint8Array(n))); c.close(); } }));

  it('plays the sound in order as it comes, whole samples only, and ends', async () => {
    const audio = fakeContext();
    const states: string[] = [];
    const player = createSpeechPlayer({ speak: async () => stream(24001, 24000, 999), createContext: () => audio.context });
    player.subscribe(() => states.push(`${player.getState().phase} ${player.getState().messageId}`));
    player.toggle('m1');
    await settle();
    // The pieces are cut anywhere (the first one in the middle of a sample); together they are 49 000 bytes.
    assert.equal(audio.scheduled.reduce((n, s) => n + s.length, 0), (24001 + 24000 + 999) / 2);
    for (let i = 1; i < audio.scheduled.length; i += 1) {
      const before = audio.scheduled[i - 1];
      assert.ok(Math.abs(audio.scheduled[i].at - (before.at + before.length / 24000)) < 1e-9, 'one after another');
    }
    audio.scheduled.at(-1)!.source.onended?.();
    assert.deepEqual(states, ['loading m1', 'playing m1', 'idle null']);
    assert.equal(audio.isClosed(), true);
  });

  it('stops at the second press and asks the server to stop', async () => {
    const audio = fakeContext();
    let signal: AbortSignal | undefined;
    const player = createSpeechPlayer({
      speak: async (_id, s) => { signal = s; return new Response(new ReadableStream({ start(c) { c.enqueue(new Uint8Array(48000)); } })); },
      createContext: () => audio.context,
    });
    player.toggle('m1');
    await settle();
    player.toggle('m1');
    assert.equal(signal?.aborted, true);
    assert.deepEqual(player.getState(), { messageId: null, phase: 'idle', failedMessageId: null });
    assert.ok(audio.scheduled.every((s) => s.source.stopped));
    assert.equal(audio.isClosed(), true);
  });

  it('says so when the sound cannot be had, and forgets it at the next press', async () => {
    for (const speak of [async () => { throw new VoiceError('voice_failed'); }, async () => stream(), async () => new Response(new ReadableStream({ start(c) { c.error(new Error('broke')); } }))]) {
      const player = createSpeechPlayer({ speak, createContext: () => fakeContext().context });
      player.toggle('m1');
      await settle();
      assert.deepEqual(player.getState(), { messageId: null, phase: 'idle', failedMessageId: 'm1' });
      player.toggle('m1');
      assert.equal(player.getState().failedMessageId, null);
      player.stop();
    }
  });

  it('tells the minutes from the money: «не хватает минут» for the minutes, «сообщите в поддержку» for the money of the voice (migration 158)', async () => {
    for (const [code, state] of [['minutes_used', { notEnoughMinutes: true }], ['voice_cost_cap', { supportNeeded: true }]] as const) {
      const player = createSpeechPlayer({ speak: async () => { throw new VoiceError(code); }, createContext: () => fakeContext().context });
      player.toggle('m1');
      await settle();
      assert.deepEqual(player.getState(), { messageId: null, phase: 'idle', failedMessageId: 'm1', ...state });
      player.stop();
    }
  });

  it('plays one answer at a time', async () => {
    const asked: string[] = [];
    const player = createSpeechPlayer({ speak: async (id) => { asked.push(id); return stream(48000); }, createContext: () => fakeContext().context });
    player.toggle('m1');
    player.toggle('m2');
    await settle();
    assert.equal(player.getState().messageId, 'm2');
  });
});
