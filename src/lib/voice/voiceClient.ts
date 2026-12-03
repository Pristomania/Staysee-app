/** The requests of the app to the function «voice». Kept apart from the database client so they can be tested. */
import type { VoiceMinutes } from './voiceMinutes';

export interface VoiceStatus {
  /** For the counter and the notice before the end; absent from an older server, null on a plan without voice. */
  minutes?: VoiceMinutes | null;
  dictation: { available: boolean; reason: string | null; remainingSeconds: number | null; maxRecordingSeconds: number };
  speech: { available: boolean; reason: string | null };
  /**
   * The voice of «Слушать» in the conversation asked about: only the premium plan chooses, for each conversation. `chosen` is false until the
   * person decided (or put it off) in that conversation. Absent from an older server and for an account without the voice.
   */
  voice?: { canChoose: boolean; current: string; chosen: boolean };
}

export class VoiceError extends Error {
  readonly code: string;
  constructor(code: string) {
    super(code);
    this.code = code;
  }
}

export interface VoiceClient {
  /** null when the state cannot be had: the app then behaves as without the server voice. The voice is the one of the conversation asked about. */
  status(conversationId?: string | null): Promise<VoiceStatus | null>;
  transcribe(wav: Uint8Array, conversationId: string | null, signal?: AbortSignal): Promise<{ text: string; remainingSeconds: number | null }>;
  /** The sound of a saved answer: 16-bit mono at 24 kHz, as it is made. */
  speak(messageId: string, signal: AbortSignal): Promise<Response>;
  /** Saves the voice for «Слушать» in ONE conversation (premium only); gives back the voice the server kept. */
  chooseVoice(conversationId: string, voice: string): Promise<string>;
}

export function createVoiceClient(deps: {
  url: string;
  anonKey: string;
  getToken(): Promise<string | null>;
  fetch: typeof fetch;
}): VoiceClient {
  async function send(action: string, init: { headers?: Record<string, string>; body?: BodyInit; signal?: AbortSignal; conversationId?: string | null }): Promise<Response> {
    const token = await deps.getToken();
    if (!token) throw new VoiceError('no_session');
    const conversation = init.conversationId ? `&conversation=${encodeURIComponent(init.conversationId)}` : '';
    return deps.fetch(`${deps.url}/functions/v1/voice?action=${action}${conversation}`, {
      method: 'POST',
      headers: { apikey: deps.anonKey, Authorization: `Bearer ${token}`, ...init.headers },
      ...(init.body !== undefined ? { body: init.body } : {}),
      ...(init.signal ? { signal: init.signal } : {}),
    });
  }
  async function refusal(response: Response): Promise<VoiceError> {
    const data = await response.json().catch(() => null) as { error?: unknown } | null;
    return new VoiceError(typeof data?.error === 'string' ? data.error : 'voice_failed');
  }

  return {
    async status(conversationId) {
      try {
        const response = await send('status', { conversationId });
        if (!response.ok) return null;
        const data = await response.json() as VoiceStatus;
        if (typeof data?.dictation?.available !== 'boolean' || typeof data.speech?.available !== 'boolean') return null;
        return data;
      } catch {
        return null;
      }
    },
    async transcribe(wav, conversationId, signal) {
      const ask = () => send('transcribe', {
        headers: { 'Content-Type': 'audio/wav', ...(conversationId ? { 'X-Conversation-Id': conversationId } : {}) },
        body: wav as unknown as BodyInit,
        signal,
      });
      let response: Response;
      try {
        response = await ask();
      } catch (error) {
        if (error instanceof VoiceError || signal?.aborted) throw error;
        // The connection failed: the recording is not to be lost for one blink of the network.
        response = await ask();
      }
      if (!response.ok) throw await refusal(response);
      const data = await response.json() as { text?: unknown; remainingSeconds?: unknown };
      if (typeof data.text !== 'string') throw new VoiceError('voice_failed');
      return { text: data.text, remainingSeconds: typeof data.remainingSeconds === 'number' ? data.remainingSeconds : null };
    },
    async speak(messageId, signal) {
      const ask = () => send('speak', { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messageId }), signal });
      let response = await ask();
      // A reading stopped a moment ago may still be giving its place back: one more try.
      if (response.status === 429) {
        await new Promise((resolve) => setTimeout(resolve, 1500));
        if (!signal.aborted) response = await ask();
      }
      if (!response.ok || !response.body) throw await refusal(response);
      return response;
    },
    async chooseVoice(conversationId, voice) {
      const response = await send('set_voice', { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ voice, conversationId }) });
      if (!response.ok) throw await refusal(response);
      const data = await response.json().catch(() => null) as { voice?: unknown } | null;
      if (typeof data?.voice !== 'string') throw new VoiceError('voice_failed');
      return data.voice;
    },
  };
}
