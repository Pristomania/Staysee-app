/**
 * «Слушать»: plays the sound of an answer as it arrives from the server (16-bit mono at 24 kHz), one answer at a time.
 * A second press stops it. The audio context is made inside the press itself, so a phone lets it sound.
 */

const RATE = 24000;
import { beginOptionalOperation, type BeginUsageOperation } from '../productUsage/operations';
/** Half a second: short enough to start at once, long enough to join without gaps. */
const PIECE_BYTES = RATE;
const LEAD_SECONDS = 0.1;

export interface PlayerSource {
  buffer: unknown;
  onended: (() => void) | null;
  connect(destination: unknown): void;
  start(at: number): void;
  stop(): void;
}

export interface PlayerAudioContext {
  readonly currentTime: number;
  readonly destination: unknown;
  createBuffer(channels: number, length: number, rate: number): { copyToChannel(data: Float32Array, channel: number): void };
  createBufferSource(): PlayerSource;
  resume(): Promise<void>;
  close(): Promise<void>;
}

export interface SpeechState {
  messageId: string | null;
  phase: 'idle' | 'loading' | 'playing';
  failedMessageId: string | null;
  /** The reading did not start because it does not fit into the voice minutes left. */
  notEnoughMinutes?: boolean;
  /** The reading did not start because the money of the voice is spent before its minutes (migration 158): support is to be written to. */
  supportNeeded?: boolean;
}

export interface SpeechPlayer {
  getState(): SpeechState;
  subscribe(listener: () => void): () => void;
  toggle(messageId: string): void;
  stop(): void;
}

export function createSpeechPlayer(deps: {
  speak(messageId: string, signal: AbortSignal): Promise<Response>;
  createContext(): PlayerAudioContext;
  beginOperation?: BeginUsageOperation;
}): SpeechPlayer {
  const listeners = new Set<() => void>();
  let state: SpeechState = { messageId: null, phase: 'idle', failedMessageId: null };
  let current: { abort: AbortController; context: PlayerAudioContext; sources: PlayerSource[] } | null = null;
  let finishUsage: ReturnType<BeginUsageOperation> = () => undefined;

  const publish = (next: SpeechState) => {
    state = next;
    for (const listener of listeners) listener();
  };
  const release = () => {
    const playing = current;
    current = null;
    if (!playing) return;
    playing.abort.abort();
    for (const source of playing.sources) {
      source.onended = null;
      try {
        source.stop();
      } catch {
        // It had ended already.
      }
    }
    void playing.context.close().catch(() => undefined);
  };
  const stop = () => {
    finishUsage('cancelled');
    release();
    publish({ messageId: null, phase: 'idle', failedMessageId: null });
  };

  async function run(messageId: string, playing: NonNullable<typeof current>): Promise<void> {
    let pending = new Uint8Array(0);
    let next = 0;
    let streamEnded = false;
    const mine = () => current === playing;
    const done = () => {
      if (!mine()) return;
      finishUsage('success');
      release();
      publish({ messageId: null, phase: 'idle', failedMessageId: null });
    };
    const schedule = (bytes: Uint8Array) => {
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const samples = new Float32Array(bytes.length / 2);
      for (let i = 0; i < samples.length; i += 1) samples[i] = view.getInt16(i * 2, true) / 32768;
      const buffer = playing.context.createBuffer(1, samples.length, RATE);
      buffer.copyToChannel(samples, 0);
      const source = playing.context.createBufferSource();
      source.buffer = buffer;
      source.connect(playing.context.destination);
      const at = Math.max(next, playing.context.currentTime + LEAD_SECONDS);
      next = at + samples.length / RATE;
      playing.sources.push(source);
      source.onended = () => {
        if (streamEnded && playing.sources[playing.sources.length - 1] === source) done();
      };
      source.start(at);
      if (state.phase !== 'playing') publish({ messageId, phase: 'playing', failedMessageId: null });
    };

    try {
      const response = await deps.speak(messageId, playing.abort.signal);
      const reader = response.body!.getReader();
      while (mine()) {
        const { value, done: ended } = await reader.read();
        if (ended) break;
        const joined = new Uint8Array(pending.length + value.length);
        joined.set(pending);
        joined.set(value, pending.length);
        pending = joined;
        if (pending.length >= PIECE_BYTES) {
          const whole = pending.length - (pending.length % 2);
          schedule(pending.slice(0, whole));
          pending = pending.slice(whole);
        }
      }
      if (!mine()) return;
      if (pending.length >= 2) schedule(pending.slice(0, pending.length - (pending.length % 2)));
      if (playing.sources.length === 0) throw new Error('no_sound');
      streamEnded = true;
    } catch (error) {
      if (!mine()) return;
      release();
      const code = (error as { code?: unknown } | null)?.code;
      finishUsage(code==='minutes_used'||code==='voice_cost_cap'||code==='not_in_plan'?'blocked':'error');
      publish({
        messageId: null, phase: 'idle', failedMessageId: messageId,
        ...(code === 'minutes_used' ? { notEnoughMinutes: true } : {}),
        ...(code === 'voice_cost_cap' ? { supportNeeded: true } : {}),
      });
    }
  }

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    toggle(messageId) {
      if (state.messageId === messageId) {
        stop();
        return;
      }
      finishUsage('cancelled');
      release();
      finishUsage = beginOptionalOperation(deps.beginOperation);
      let context: PlayerAudioContext;
      try {
        context = deps.createContext();
      } catch {
        finishUsage('error');
        publish({ messageId: null, phase: 'idle', failedMessageId: messageId });
        return;
      }
      void context.resume().catch(() => undefined);
      current = { abort: new AbortController(), context, sources: [] };
      publish({ messageId, phase: 'loading', failedMessageId: null });
      void run(messageId, current);
    },
    stop,
  };
}
