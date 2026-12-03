import { createVoiceClient, VoiceError, type VoiceStatus } from './voiceClient';
import { VOICE_CHOICE_COPY, voiceChoiceFailureText, voiceChoiceView, voiceSampleUrl } from './voiceChoiceView';
import { DEFAULT_VOICE_ID, VOICE_CHOICES } from '../voiceCatalog';

function assert(condition: unknown, message = 'assertion failed'): asserts condition {
  if (!condition) throw new Error(message);
}

function assertEqual<T>(actual: T, expected: T, message = 'values must be equal'): void {
  assert(Object.is(actual, expected), `${message}: ${String(actual)} !== ${String(expected)}`);
}

async function runCase(name: string, callback: () => void | Promise<void>): Promise<void> {
  await callback();
  console.log(`PASS: ${name}`);
}

function status(voice?: { canChoose: boolean; current: string }): VoiceStatus {
  return {
    dictation: { available: true, reason: null, remainingSeconds: 600, maxRecordingSeconds: 300 },
    speech: { available: true, reason: null },
    ...(voice ? { voice } : {}),
  };
}

function clientWith(respond: (url: string, init: RequestInit | undefined) => Response) {
  const calls: Array<{ url: string; init: RequestInit | undefined }> = [];
  const client = createVoiceClient({
    url: 'https://example.test',
    anonKey: 'anon',
    getToken: async () => 'token',
    fetch: async (input, init) => {
      calls.push({ url: String(input), init });
      return respond(String(input), init);
    },
  });
  return { client, calls };
}

await runCase('an account without the voice sees nothing about the choice', () => {
  assertEqual(voiceChoiceView(null).kind, 'hidden');
  assertEqual(voiceChoiceView(status()).kind, 'hidden', 'an older server or an account without the voice says nothing about it');
});

await runCase('a plan that cannot choose is offered to go up', () => {
  assertEqual(voiceChoiceView(status({ canChoose: false, current: DEFAULT_VOICE_ID })).kind, 'locked');
});

await runCase('the premium plan chooses and sees the voice kept for it', () => {
  const view = voiceChoiceView(status({ canChoose: true, current: 'calm_male' }));
  assert(view.kind === 'choose');
  assertEqual(view.current, 'calm_male');
});

await runCase('a voice the app does not know falls back to the main one, so that the list always shows one chosen', () => {
  const view = voiceChoiceView(status({ canChoose: true, current: 'someone_new' }));
  assert(view.kind === 'choose');
  assertEqual(view.current, DEFAULT_VOICE_ID);
});

await runCase('every voice of the list has a sample at the address the app keeps', () => {
  for (const choice of VOICE_CHOICES) assertEqual(voiceSampleUrl(choice.id), `/voice-samples/${choice.id}.mp3`);
});

await runCase('the words of the failures: the plan is named only when it is the reason', () => {
  assertEqual(voiceChoiceFailureText('not_in_plan'), VOICE_CHOICE_COPY.notInPlan);
  assertEqual(voiceChoiceFailureText('unavailable'), VOICE_CHOICE_COPY.failed);
  assertEqual(voiceChoiceFailureText(null), VOICE_CHOICE_COPY.failed);
});

await runCase('the texts do not name a provider or a person', () => {
  const all = JSON.stringify(VOICE_CHOICE_COPY) + JSON.stringify(VOICE_CHOICES);
  assert(!/cloud|yandex|яндекс|клауд|bab|gli|tsb|mer-/i.test(all), 'no provider and no voice name on the screen');
});

await runCase('the choice goes to the server as it is and the kept voice is given back', async () => {
  const { client, calls } = clientWith(() => new Response(JSON.stringify({ voice: 'warm' }), { status: 200 }));
  assertEqual(await client.chooseVoice('warm'), 'warm');
  assertEqual(calls.length, 1);
  assert(calls[0].url.endsWith('/functions/v1/voice?action=set_voice'), calls[0].url);
  assertEqual(calls[0].init?.method, 'POST');
  assertEqual(calls[0].init?.body, JSON.stringify({ voice: 'warm' }));
});

await runCase('a refusal of the server comes with its own code', async () => {
  const { client } = clientWith(() => new Response(JSON.stringify({ error: 'not_in_plan' }), { status: 403 }));
  let code = '';
  try { await client.chooseVoice('warm'); } catch (error) { code = error instanceof VoiceError ? error.code : 'other'; }
  assertEqual(code, 'not_in_plan');
});

await runCase('an answer without the voice is not taken for a saved choice', async () => {
  const { client } = clientWith(() => new Response('{}', { status: 200 }));
  let code = '';
  try { await client.chooseVoice('warm'); } catch (error) { code = error instanceof VoiceError ? error.code : 'other'; }
  assertEqual(code, 'voice_failed');
});

console.log('voiceChoiceView.cases.test.ts — all passed');
