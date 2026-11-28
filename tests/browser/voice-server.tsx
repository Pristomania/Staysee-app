/**
 * The server voice in a real browser: the microphone through the audio worklet into the recording, the dictation bar,
 * and the playing of «Слушать». The server is replaced by functions here; no account and no paid call is used.
 * Open with a browser that has a microphone (or --use-fake-device-for-media-stream) and read window.__voiceResult.
 */
import { createRoot } from 'react-dom/client';

import { VoiceDictationBar } from '../../src/components/chat/VoiceDictationBar';
import { ListenButton } from '../../src/components/chat/ListenButton';
import { browserLocalVoicePlatform } from '../../src/lib/localVoiceDictation';
import { createCloudDictationAdapter } from '../../src/lib/voice/cloudDictation';
import { createSpeechPlayer, type PlayerAudioContext } from '../../src/lib/voice/speechPlayer';
import { createVoiceDictationController } from '../../src/lib/voiceDictationController';

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function until(condition: () => boolean, ms = 10_000): Promise<boolean> {
  for (let waited = 0; waited < ms; waited += 50) {
    if (condition()) return true;
    await wait(50);
  }
  return condition();
}

async function run() {
  const result: Record<string, unknown> = {};
  const root = createRoot(document.getElementById('root')!);

  // Dictation: record two seconds of the microphone.
  let recording: Uint8Array | null = null;
  const controller = createVoiceDictationController({
    adapter: createCloudDictationAdapter({
      platform: browserLocalVoicePlatform(),
      maxSeconds: () => 300,
      transcribe: async (wav) => {
        recording = wav;
        await wait(200);
        return 'слова с сервера';
      },
      onFailure: () => { result.failure = true; },
    }),
  });
  const draw = () => {
    const snapshot = controller.getSnapshot();
    root.render(
      <VoiceDictationBar elapsedMs={snapshot.elapsedMs} level={snapshot.level} phase={snapshot.phase} onStop={controller.stop}
        server={{ remainingSeconds: 3500, maxSeconds: 300 }} textClass="" mutedClass="" />,
    );
  };
  controller.subscribe(draw);
  let level = 0;
  controller.subscribe(() => { level = Math.max(level, controller.getSnapshot().level); });
  await controller.start('Начало.');
  result.listening = await until(() => controller.getSnapshot().phase === 'listening');
  await wait(2200);
  result.barWhileRecording = document.getElementById('root')!.textContent;
  controller.stop();
  await wait(50);
  result.barWhileRecognising = document.getElementById('root')!.textContent;
  await until(() => controller.getSnapshot().phase === 'idle' || controller.getSnapshot().phase === 'error');
  result.phaseAfter = controller.getSnapshot().phase;
  result.error = controller.getSnapshot().errorCode;
  result.draft = controller.getSnapshot().previewDraft;
  result.soundLevelSeen = level > 0;
  const wav = recording as Uint8Array | null;
  if (wav) {
    const view = new DataView(wav.buffer);
    let loud = 0;
    for (let at = 44; at + 1 < wav.length; at += 2) loud = Math.max(loud, Math.abs(view.getInt16(at, true)));
    result.recording = { rate: view.getUint32(24, true), seconds: (wav.length - 44) / 32000, loudest: loud };
  }

  // Listening: one second and a half of tone, arriving in uneven pieces.
  const tone = new Int16Array(36_000).map((_, i) => Math.round(Math.sin(i / 12) * 3000));
  const bytes = new Uint8Array(tone.buffer);
  const player = createSpeechPlayer({
    speak: async () => new Response(new ReadableStream({
      async start(stream) {
        for (let at = 0; at < bytes.length; at += 7001) {
          stream.enqueue(bytes.slice(at, at + 7001));
          await wait(20);
        }
        stream.close();
      },
    })),
    createContext: () => new AudioContext() as unknown as PlayerAudioContext,
  });
  const phases: string[] = [];
  const started = performance.now();
  player.subscribe(() => {
    const state = player.getState();
    phases.push(state.failedMessageId ? 'failed' : state.phase);
    root.render(<ListenButton phase={state.phase} failed={state.failedMessageId !== null} onPress={() => player.toggle('m')} mutedClass="" />);
  });
  player.toggle('m');
  await until(() => player.getState().phase === 'playing');
  await wait(100);
  result.buttonWhilePlaying = document.getElementById('root')!.textContent;
  await until(() => player.getState().phase === 'idle');
  result.phases = phases;
  result.playedSeconds = (performance.now() - started) / 1000;
  result.buttonAfter = document.getElementById('root')!.textContent;

  (window as unknown as { __voiceResult: unknown }).__voiceResult = result;
}

run().catch((error) => {
  (window as unknown as { __voiceResult: unknown }).__voiceResult = { crashed: String(error?.stack ?? error) };
});
