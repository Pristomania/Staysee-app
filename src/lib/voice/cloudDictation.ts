/**
 * Dictation recognised on the server: the voice is recorded here and sent after «Стоп», the words come back at once.
 * It follows the same contract as the dictation on the device (voiceDictationContract.ts), so the screen does not care
 * which one it talks to.
 */
import { voiceLevelFromSamples, type VoiceDictationAdapter, type VoiceDictationErrorCode } from '../voiceDictationContract';
import type { LocalAudioContextLike, LocalVoicePlatform, MediaStreamLike, VoiceCaptureGraph } from '../localVoiceDictation';
import { createWavRecorder, type WavRecorder } from './recording';

/** A touch of the button: too short to hold a word, so nothing is sent. */
const MIN_SECONDS = 0.4;
const PROCESSOR = 'voice-capture';

export type CapturePlatform = Pick<LocalVoicePlatform, 'createAudioContext' | 'getUserMedia' | 'captureProcessorUrl' | 'setTimeout' | 'clearTimeout'>;

export function createCloudDictationAdapter(deps: {
  platform: CapturePlatform;
  /** The longest recording allowed right now. */
  maxSeconds(): number;
  transcribe(wav: Uint8Array, signal: AbortSignal): Promise<string>;
  /** The server could not recognise it. */
  onFailure(): void;
}): VoiceDictationAdapter {
  const { createAudioContext, getUserMedia } = deps.platform;
  return {
    supported: createAudioContext !== null && getUserMedia !== null,
    async start(callbacks) {
      if (!createAudioContext || !getUserMedia) throw new Error('voice_dictation_unsupported');
      let active = true;
      let stopRequested = false;
      let stream: MediaStreamLike | null = null;
      let context: LocalAudioContextLike | null = null;
      let graph: VoiceCaptureGraph | null = null;
      let recorder: WavRecorder | null = null;
      let limit: number | null = null;
      const abort = new AbortController();

      const release = () => {
        if (limit !== null) deps.platform.clearTimeout(limit);
        limit = null;
        if (graph) {
          graph.port.onmessage = null;
          graph.disconnect();
        }
        graph = null;
        for (const track of stream?.getTracks() ?? []) track.stop();
        stream = null;
        if (context) void context.close().catch(() => undefined);
        context = null;
      };
      const finish = (error: VoiceDictationErrorCode | null) => {
        if (!active) return;
        active = false;
        release();
        if (error) callbacks.onError(error);
        else callbacks.onEnd();
      };

      const send = async () => {
        const recording = recorder;
        release();
        if (!recording) return finish(null);
        if (recording.seconds() < MIN_SECONDS) return finish('no-speech');
        let text: string;
        try {
          text = await deps.transcribe(recording.wav(), abort.signal);
        } catch {
          if (!active) return;
          deps.onFailure();
          return finish('cloud-failed');
        }
        if (!active) return;
        if (!text) return finish('no-speech');
        callbacks.onTranscript({ finalText: text, interimText: '' });
        finish(null);
      };

      const stop = () => {
        if (!active || stopRequested) return;
        stopRequested = true;
        void send();
      };

      const begin = async () => {
        let microphone: MediaStreamLike;
        try {
          microphone = await getUserMedia();
        } catch {
          return finish('permission-denied');
        }
        if (!active || stopRequested) {
          for (const track of microphone.getTracks()) track.stop();
          return;
        }
        stream = microphone;
        try {
          context = createAudioContext();
          await context.resume();
          await context.addWorkletModule(deps.platform.captureProcessorUrl);
        } catch {
          return finish('unsupported');
        }
        if (!active || stopRequested || !context) return;
        const made = createWavRecorder(context.sampleRate);
        recorder = made;
        graph = context.createCaptureGraph(microphone, PROCESSOR);
        let heard = false;
        graph.port.onmessage = (event) => {
          if (!active || stopRequested) return;
          const samples = event.data as Float32Array;
          // «Слушаю…» only once the sound really flows (a phone takes a moment): words said earlier would be lost.
          if (!heard) {
            heard = true;
            limit = deps.platform.setTimeout(() => {
              limit = null;
              stop();
            }, deps.maxSeconds() * 1000);
            callbacks.onStart();
          }
          callbacks.onLevel(voiceLevelFromSamples(samples));
          made.push(samples);
        };
      };

      void begin();
      return {
        stop,
        dispose() {
          active = false;
          abort.abort();
          release();
        },
      };
    },
  };
}

/** The server when it allows it now, else the device. */
export function createHybridDictationAdapter(parts: {
  cloud: VoiceDictationAdapter;
  device: VoiceDictationAdapter;
  useCloud(): boolean;
}): VoiceDictationAdapter {
  const chosen = () => (parts.useCloud() && parts.cloud.supported ? parts.cloud : parts.device);
  return {
    get supported() {
      return chosen().supported;
    },
    start: (callbacks) => chosen().start(callbacks),
  };
}
