/**
 * The voice on Yandex SpeechKit, the reserve of the voice of Cloud.ru (03.12.2026): it speaks a part of a reply and recognises a dictation when
 * Cloud.ru does not answer. A Russian host like Cloud.ru; every request carries `x-data-logging-enabled: false`, the header that tells Yandex not
 * to keep the recording or the text. Errors carry only the status, never what was said.
 *
 *  - Speech: SpeechKit v3 (`utteranceSynthesis`), 16-bit mono at 24 kHz, the very sound of Cloud.ru, so the player of the app does not change.
 *    A part is up to 250 signs: one billing request of Yandex.
 *  - Dictation: SpeechKit v1 (`stt:recognize`), a recording of 25 seconds at most, so a longer one goes in pieces (the limit of the host is 30 s).
 */
import { SPEECH_SAMPLE_RATE } from "./cloudruVoice.ts";
import type { VoiceReserve } from "./voiceCatalog.ts";
import { DICTATION_SAMPLE_RATE } from "./wav.ts";

export const YANDEX_TTS_URL = "https://tts.api.cloud.yandex.net/tts/v3/utteranceSynthesis";
export const YANDEX_STT_URL = "https://stt.api.cloud.yandex.net/speech/v1/stt:recognize";
export const YANDEX_SPEECH_KEY_ENV = "YANDEX_SPEECH_API_KEY";
/** The longest piece of a dictation sent at once. */
export const STT_CHUNK_SECONDS = 25;
const WAV_HEADER = 44;
const TTS_TIMEOUT_MS = 30_000;
const STT_TIMEOUT_MS = 40_000;

export class YandexVoiceError extends Error {
  readonly status?: number;
  constructor(message: string, status?: number) {
    super(message);
    this.status = status;
  }
}

const headers = (apiKey: string): Record<string, string> => ({ Authorization: `Api-Key ${apiKey}`, "x-data-logging-enabled": "false" });

/** The request to speak one part. The new family has its own `model` in the request, the old one has none. */
export function speechRequestBody(text: string, reserve: VoiceReserve): Record<string, unknown> {
  return {
    ...(reserve.model === "livetts" ? { model: "livetts" } : {}),
    text,
    outputAudioSpec: { rawAudio: { sampleRateHertz: SPEECH_SAMPLE_RATE } },
    loudnessNormalizationType: "LUFS",
    hints: [{ voice: reserve.voice }, ...(reserve.role ? [{ role: reserve.role }] : []), { speed: reserve.speed }],
  };
}

export async function speakPartOnYandex(
  text: string,
  reserve: VoiceReserve,
  options: { apiKey: string; onAudio: (audio: Uint8Array) => void; signal?: AbortSignal; fetchImpl?: typeof fetch },
): Promise<void> {
  const send = options.fetchImpl ?? ((url, init) => fetch(url, init));
  const timeout = AbortSignal.timeout(TTS_TIMEOUT_MS);
  const response = await send(YANDEX_TTS_URL, {
    method: "POST",
    headers: { ...headers(options.apiKey), "Content-Type": "application/json" },
    body: JSON.stringify(speechRequestBody(text, reserve)),
    signal: options.signal ? AbortSignal.any([options.signal, timeout]) : timeout,
  });
  if (!response.ok) throw new YandexVoiceError("speech refused", response.status);
  // The answer is lines of JSON, each with a piece of the sound in base64.
  let heard = false;
  for (const line of (await response.text()).split("\n")) {
    if (!line.trim()) continue;
    let data: unknown;
    try {
      data = (JSON.parse(line) as { result?: { audioChunk?: { data?: unknown } } })?.result?.audioChunk?.data;
    } catch {
      continue;
    }
    if (typeof data !== "string" || data.length === 0) continue;
    heard = true;
    options.onAudio(Uint8Array.from(atob(data), (character) => character.charCodeAt(0)));
  }
  if (!heard) throw new YandexVoiceError("speech empty");
}

/** The sound of a recording cut into pieces no longer than `seconds` (16-bit mono, so the cut never falls inside a sample). */
export function splitRecording(pcm: Uint8Array, seconds: number = STT_CHUNK_SECONDS): Uint8Array[] {
  const size = DICTATION_SAMPLE_RATE * 2 * seconds;
  const pieces: Uint8Array[] = [];
  for (let at = 0; at < pcm.length; at += size) pieces.push(pcm.subarray(at, Math.min(pcm.length, at + size)));
  return pieces;
}

/** The text of a dictation (the WAV the app writes: the plain header, 16 kHz, mono, 16 bits), piece by piece. */
export async function transcribeOnYandex(
  recording: Uint8Array,
  options: { apiKey: string; fetchImpl?: typeof fetch },
): Promise<string> {
  const send = options.fetchImpl ?? ((url, init) => fetch(url, init));
  const query = `lang=ru-RU&format=lpcm&sampleRateHertz=${DICTATION_SAMPLE_RATE}`;
  const texts: string[] = [];
  for (const piece of splitRecording(recording.subarray(WAV_HEADER))) {
    const response = await send(`${YANDEX_STT_URL}?${query}`, {
      method: "POST",
      headers: headers(options.apiKey),
      body: piece as unknown as BodyInit,
      signal: AbortSignal.timeout(STT_TIMEOUT_MS),
    });
    if (!response.ok) throw new YandexVoiceError("recognition refused", response.status);
    const data = await response.json().catch(() => null) as { result?: unknown } | null;
    if (typeof data?.result !== "string") throw new YandexVoiceError("recognition answer unreadable");
    if (data.result.trim()) texts.push(data.result.trim());
  }
  return texts.join(" ");
}
