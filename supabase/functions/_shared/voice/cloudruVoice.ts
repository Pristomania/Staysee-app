/**
 * The two voice requests to Cloud.ru, both to models of its own placement: recognising a recording (GigaASR, a file) and
 * speaking a text (SaluteSpeech, events over a socket). Errors carry only the status, never what was said.
 */
import { withConnectRetry } from "../connectRetry.ts";
import { DICTATION_MODEL, SPEECH_MODEL } from "./pricing.ts";
import type { TextSocket } from "./webSocket.ts";

export const CLOUDRU_VOICE_HOST = "foundation-models.api.cloud.ru";
export const CLOUDRU_REALTIME_PATH = "/v1/realtime";
export const SPEECH_SAMPLE_RATE = 24000;
export const DEFAULT_VOICE = "Bab-Energetic";
const TRANSCRIBE_URL = `https://${CLOUDRU_VOICE_HOST}/v1/audio/transcriptions`;
const TRANSCRIBE_TIMEOUT_MS = 90_000;

export class CloudruVoiceError extends Error {
  readonly status?: number;
  constructor(message: string, status?: number) {
    super(message);
    this.status = status;
  }
}

export async function transcribeRussian(
  recording: Uint8Array,
  options: {
    apiKey: string;
    fetchImpl?: (url: string, init: { method: "POST"; headers: Record<string, string>; body: FormData; signal: AbortSignal }) => Promise<Response>;
  },
): Promise<string> {
  const form = new FormData();
  form.append("model", DICTATION_MODEL);
  form.append("language", "ru");
  form.append("file", new Blob([recording as Uint8Array<ArrayBuffer>], { type: "audio/wav" }), "speech.wav");
  const send = withConnectRetry(options.fetchImpl ?? ((url, init) => fetch(url, init)));
  const response = await send(TRANSCRIBE_URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${options.apiKey}` },
    body: form,
    signal: AbortSignal.timeout(TRANSCRIBE_TIMEOUT_MS),
  });
  if (!response.ok) throw new CloudruVoiceError("recognition refused", response.status);
  const data = await response.json().catch(() => null) as { text?: unknown } | null;
  if (typeof data?.text !== "string") throw new CloudruVoiceError("recognition answer unreadable");
  return data.text.trim();
}

/** Speaks one part of a text over an open socket; the sound (16-bit mono, 24 kHz) is handed on as it arrives. */
export async function speakPart(
  socket: TextSocket,
  text: string,
  voice: string,
  onAudio: (audio: Uint8Array) => void,
): Promise<void> {
  await socket.send(JSON.stringify({
    type: "response.create",
    model: SPEECH_MODEL,
    response: {
      output_modalities: ["audio"],
      audio: { output: { format: { type: "audio/pcm", rate: SPEECH_SAMPLE_RATE }, voice, speed: 1 } },
      input: [{ type: "message", role: "user", content: [{ type: "input_text", text }] }],
    },
  }));
  while (true) {
    const message = await socket.receive();
    if (message === null) throw new CloudruVoiceError("speech ended early");
    let event: { type?: string; delta?: string; response?: { status?: string } };
    try {
      event = JSON.parse(message);
    } catch {
      throw new CloudruVoiceError("speech answer unreadable");
    }
    if (event.type === "response.output_audio.delta" && typeof event.delta === "string") {
      onAudio(Uint8Array.from(atob(event.delta), (character) => character.charCodeAt(0)));
    } else if (event.type === "error") {
      throw new CloudruVoiceError("speech refused");
    } else if (event.type === "response.done") {
      const status = event.response?.status;
      if (status === "failed" || status === "cancelled" || status === "incomplete") throw new CloudruVoiceError(`speech ${status}`);
      return;
    }
  }
}
