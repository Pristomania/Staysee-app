/**
 * The rules of the function «voice» (approved 28.11.2026), apart from the database and Cloud.ru so they can be tested:
 *  - the minutes of dictation and listening are shared; the database says what is left (voice_allowance);
 *  - dictation: the basic and premium plans, at most five minutes at a time and never more than what is left;
 *  - «Слушать»: the premium plan, only a saved answer of Stacy that the person may read, taken from the database by its
 *    number (a text sent by the browser is never read aloud), in the voice the person chose (premium; the main voice otherwise);
 *  - when Cloud.ru does not answer, its reserve on Yandex speaks and recognises (03.12.2026); every piece of sound says who made it;
 *  - every request that was paid for is written down with its seconds, at the price of the one who did the work.
 */
import type { PaidWork, PaidWorkKind } from "../paidWork.ts";
import { CloudruVoiceError } from "./cloudruVoice.ts";
import {
  DICTATION_MODEL,
  dictationCostUsd,
  SPEECH_MODEL,
  speechCostUsd,
  YANDEX_DICTATION_MODEL,
  YANDEX_SPEECH_MODEL,
  yandexDictationCostUsd,
  yandexSpeechCostUsd,
} from "./pricing.ts";
import { halveForSpeech, speechTextOf, splitForSpeech } from "./speechText.ts";
import { isVoiceId, voiceOption, type VoiceHost, type VoiceOption } from "./voiceCatalog.ts";
import { wavSeconds } from "./wav.ts";

export const MAX_DICTATION_SECONDS = 300;
/** The recording goes on for a moment after «Стоп» or the limit. */
const GRACE_SECONDS = 3;
const MAX_UPLOAD_BYTES = 10_000_000;
/** 16-bit mono sound at 24 kHz. */
const SPEECH_BYTES_PER_SECOND = 48_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export interface VoiceAllowance {
  tier: string;
  unlimited: boolean;
  allowed: boolean;
  reason: string | null;
  limit_seconds: number | null;
  /** Of the plan's minutes: what came from bought packs is not counted here. */
  used_seconds: number;
  /** Bought minutes left (migration 117). */
  pack_seconds_left?: number;
}

export interface VoiceCost {
  userId: string;
  conversationId: string | null;
  callKind: "voice_dictation" | "voice_speech";
  model: string;
  costUsd: number;
  audioSeconds: number;
  latencyMs: number;
}

/**
 * The accounts the server voice is switched on for (STAYSEE_VOICE_ACCOUNTS): their numbers separated by commas, or
 * «all». Unset means nobody: the privacy texts do not promise it yet.
 */
export function voiceSwitchedOn(setting: string | undefined, userId: string): boolean {
  const listed = (setting ?? "").split(",").map((part) => part.trim());
  return listed.includes("all") || listed.includes(userId);
}

export interface VoiceDeps {
  /** null: not signed in (401). "unavailable": the sign-in service did not answer, which is not the person's fault (503). */
  authenticate(authorization: string | null): Promise<{ userId: string; token: string } | "unavailable" | null>;
  switchedOn(userId: string): boolean;
  /** null when it could not be read: the voice is closed then. */
  allowance(userId: string): Promise<VoiceAllowance | null>;
  /** One of the person's places for paid voice work that runs at the same moment (paidWork.ts). */
  claim(userId: string, kind: Extract<PaidWorkKind, "dictation" | "speech">, unlimited: boolean): Promise<PaidWork>;
  /** The safety ceiling of an account without limits (migration 120); null when it could not be asked. */
  stopped(userId: string): Promise<boolean | null>;
  loadReply(person: { userId: string; token: string }, messageId: string): Promise<{ content: string; conversationId: string } | "not_found" | "locked" | null>;
  /** The text of a recording and who recognised it: Cloud.ru, or its reserve on Yandex when Cloud.ru did not answer. */
  transcribe(recording: Uint8Array): Promise<{ text: string; host: VoiceHost }>;
  /** Speaks one part in the voice; every piece of sound says who made it (the reserve takes a part only before any sound of it came). */
  speak(part: string, voice: VoiceOption, onAudio: (audio: Uint8Array, host: VoiceHost) => void, signal: AbortSignal): Promise<void>;
  /** The voice chosen for ONE conversation (premium; owner, 03.12.2026: every conversation has its own); null when none or when it could not be read: the main voice then. */
  voiceChoice(userId: string, conversationId: string): Promise<string | null>;
  /** Keeps the choice of the conversation; "not_found" when the conversation is not the person's own. */
  saveVoiceChoice(userId: string, conversationId: string, voice: string): Promise<"saved" | "not_found" | "failed">;
  /** The reserve on Yandex answered in place of Cloud.ru: the owner is told (once in half an hour). */
  reserveUsed(kind: "dictation" | "speech"): Promise<void>;
  writeCost(cost: VoiceCost, analyticsTier?: string): Promise<void>;
  /** Cloud.ru refused the key or has no money: the owner is told. */
  refused(status: number): Promise<void>;
  /** Lets the work go on after the response has left. */
  keepAlive(work: Promise<unknown>): void;
}

export const VOICE_CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey, X-Conversation-Id",
};

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...VOICE_CORS, "Content-Type": "application/json" } });
}

function planLeft(allowance: VoiceAllowance): number | null {
  return allowance.limit_seconds === null ? null : Math.max(0, Math.floor(allowance.limit_seconds - allowance.used_seconds));
}

const packLeft = (allowance: VoiceAllowance) => Math.max(0, Math.floor(allowance.pack_seconds_left ?? 0));

/** Everything that can still be used: the plan's minutes and the bought ones. null: no limit. */
function remaining(allowance: VoiceAllowance): number | null {
  const left = planLeft(allowance);
  return left === null ? null : left + packLeft(allowance);
}

function reportRefusal(deps: VoiceDeps, error: unknown): void {
  const status = error instanceof CloudruVoiceError ? error.status : (error as { status?: number })?.status;
  if (status === 401 || status === 402 || status === 403) deps.keepAlive(deps.refused(status));
}

async function readBody(req: Request, limit: number): Promise<Uint8Array | null> {
  if (Number(req.headers.get("Content-Length") ?? 0) > limit) return null;
  const bytes = new Uint8Array(await req.arrayBuffer());
  return bytes.length > limit ? null : bytes;
}

/** Far above the longest reply (about 6 300 signs on 29.11.2026). */
const MAX_SPEECH_CHARACTERS = 15_000;
/** Russian speech runs at about 14 signs a second; counted a little slower, with a minute to spare. */
const SPEECH_CHARACTERS_PER_SECOND = 12;
const SPEECH_GRACE_SECONDS = 60;

/** Done when the cost of the request is written: until then the minutes do not show it, so its place stays taken. */
type Turn = { written: Promise<unknown> };

async function transcribe(req: Request, deps: VoiceDeps, userId: string, allowance: VoiceAllowance, turn: Turn): Promise<Response> {
  if (!allowance.allowed) return json(403, { error: allowance.reason });
  const recording = await readBody(req, MAX_UPLOAD_BYTES);
  if (recording === null) return json(413, { error: "too_long" });
  const seconds = wavSeconds(recording);
  if (seconds === null) return json(400, { error: "not_a_recording" });
  const left = remaining(allowance);
  if (seconds > Math.min(MAX_DICTATION_SECONDS, left ?? MAX_DICTATION_SECONDS) + GRACE_SECONDS) return json(413, { error: "too_long" });

  const started = Date.now();
  let recognised: { text: string; host: VoiceHost };
  try {
    recognised = await deps.transcribe(recording);
  } catch (error) {
    reportRefusal(deps, error);
    return json(502, { error: "voice_failed" });
  }
  const conversation = req.headers.get("X-Conversation-Id") ?? "";
  const reserve = recognised.host === "yandex";
  turn.written = deps.writeCost({
    userId, conversationId: UUID.test(conversation) ? conversation : null, callKind: "voice_dictation",
    model: reserve ? YANDEX_DICTATION_MODEL : DICTATION_MODEL,
    costUsd: reserve ? yandexDictationCostUsd(seconds) : dictationCostUsd(seconds), audioSeconds: seconds, latencyMs: Date.now() - started,
  }, allowance.tier);
  deps.keepAlive(turn.written);
  if (reserve) deps.keepAlive(deps.reserveUsed("dictation"));
  return json(200, { text: recognised.text, remainingSeconds: left === null ? null : Math.max(0, left - Math.ceil(seconds)) });
}

async function speak(req: Request, deps: VoiceDeps, person: { userId: string; token: string }, allowance: VoiceAllowance, turn: Turn): Promise<Response> {
  if (allowance.tier !== "premium") return json(403, { error: "not_in_plan" });
  if (!allowance.allowed) return json(403, { error: allowance.reason });
  const body = await req.json().catch(() => null) as { messageId?: unknown } | null;
  const messageId = body?.messageId;
  if (typeof messageId !== "string" || !UUID.test(messageId)) return json(400, { error: "invalid_request" });
  const reply = await deps.loadReply(person, messageId);
  if (reply === null) return json(503, { error: "unavailable" });
  if (reply === "not_found") return json(404, { error: "not_found" });
  if (reply === "locked") return json(403, { error: "conversation_locked" });
  const parts = splitForSpeech(speechTextOf(reply.content));
  if (parts.length === 0) return json(400, { error: "nothing_to_say" });
  // A saved row can be far longer than any reply: it would be read for money long after the minutes ran out.
  const characters = parts.reduce((sum, part) => sum + part.length, 0);
  if (characters > MAX_SPEECH_CHARACTERS) return json(400, { error: "too_long" });
  // A reading that clearly does not fit into the minutes left is not started.
  const left = remaining(allowance);
  if (left !== null && characters / SPEECH_CHARACTERS_PER_SECOND > left + SPEECH_GRACE_SECONDS) return json(403, { error: "minutes_used" });

  const voice = voiceOption(await deps.voiceChoice(person.userId, reply.conversationId).catch(() => null));
  const started = Date.now();
  const stop = new AbortController();
  // What every host did: the signs and the parts it began to sound, and the bytes of sound it made.
  const made: Record<VoiceHost, { characters: number; parts: number; bytes: number }> = {
    cloudru: { characters: 0, parts: 0, bytes: 0 },
    yandex: { characters: 0, parts: 0, bytes: 0 },
  };
  let firstSound: (ok: boolean) => void = () => {};
  const begun = new Promise<boolean>((resolve) => { firstSound = resolve; });
  let output!: ReadableStreamDefaultController<Uint8Array>;
  const sound = new ReadableStream<Uint8Array>({
    start(controller) { output = controller; },
    cancel() { stop.abort(); },
  });

  /** One part; when it fails before any sound of it came, its halves are tried instead. */
  async function say(part: string, tries: number): Promise<void> {
    if (stop.signal.aborted) return;
    let heard = false;
    try {
      await deps.speak(part, voice, (audio, host) => {
        if (!heard) {
          made[host].characters += part.length;
          made[host].parts += 1;
        }
        heard = true;
        made[host].bytes += audio.length;
        if (!stop.signal.aborted) output.enqueue(audio);
        firstSound(true);
      }, stop.signal);
    } catch (error) {
      const status = (error as { status?: number }).status;
      const halves = halveForSpeech(part);
      if (heard || stop.signal.aborted || !halves || tries === 0 || status === 401 || status === 402 || status === 403) throw error;
      for (const half of halves) await say(half, tries - 1);
    }
  }

  const work = (async () => {
    try {
      for (const part of parts) await say(part, 2);
      firstSound(true);
      if (!stop.signal.aborted) output.close();
    } catch (error) {
      if (!stop.signal.aborted) {
        reportRefusal(deps, error);
        firstSound(false);
        output.error(new Error("voice_failed"));
      }
    } finally {
      // Paid for: every piece whose sound began to arrive, at the price of the host that made it.
      for (const host of ["cloudru", "yandex"] as const) {
        const done = made[host];
        if (done.characters === 0) continue;
        await deps.writeCost({
          userId: person.userId, conversationId: reply.conversationId, callKind: "voice_speech",
          model: host === "yandex" ? YANDEX_SPEECH_MODEL : SPEECH_MODEL,
          costUsd: host === "yandex" ? yandexSpeechCostUsd(done.parts) : speechCostUsd(done.characters),
          audioSeconds: done.bytes / SPEECH_BYTES_PER_SECOND, latencyMs: Date.now() - started,
        }, allowance.tier);
      }
      if (made.yandex.characters > 0) deps.keepAlive(deps.reserveUsed("speech"));
    }
  })();
  turn.written = work;
  deps.keepAlive(work);

  if (!(await begun)) return json(502, { error: "voice_failed" });
  return new Response(sound, {
    headers: {
      ...VOICE_CORS,
      "Content-Type": "audio/pcm",
      "Cache-Control": "no-store",
      // The web server in front must hand the sound on as it comes.
      "X-Accel-Buffering": "no",
    },
  });
}

/**
 * The premium plan chooses the voice of one conversation among the list of voiceCatalog.ts; the choice and the conversation are checked
 * here, never taken from the browser as they are.
 */
async function setVoice(req: Request, deps: VoiceDeps, userId: string, allowance: VoiceAllowance): Promise<Response> {
  if (allowance.tier !== "premium") return json(403, { error: "not_in_plan" });
  const body = await req.json().catch(() => null) as { voice?: unknown; conversationId?: unknown } | null;
  const voice = body?.voice;
  const conversationId = body?.conversationId;
  if (!isVoiceId(voice) || typeof conversationId !== "string" || !UUID.test(conversationId)) return json(400, { error: "invalid_request" });
  const saved = await deps.saveVoiceChoice(userId, conversationId, voice);
  if (saved === "not_found") return json(404, { error: "not_found" });
  return saved === "saved" ? json(200, { voice, conversationId }) : json(503, { error: "unavailable" });
}

export async function handleVoice(req: Request, deps: VoiceDeps): Promise<Response> {
  if (req.method === "OPTIONS") return new Response(null, { headers: VOICE_CORS });
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" });
  const action = new URL(req.url).searchParams.get("action");
  if (action !== "status" && action !== "transcribe" && action !== "speak" && action !== "set_voice") return json(400, { error: "invalid_request" });
  const person = await deps.authenticate(req.headers.get("Authorization"));
  if (person === "unavailable") return json(503, { error: "unavailable" });
  if (!person) return json(401, { error: "unauthorized" });
  const open = deps.switchedOn(person.userId);
  if (!open && action !== "status") return json(403, { error: "not_enabled" });
  if (!open) {
    return json(200, {
      dictation: { available: false, reason: "not_enabled", remainingSeconds: null, maxRecordingSeconds: MAX_DICTATION_SECONDS },
      speech: { available: false, reason: "not_enabled" },
      minutes: null,
    });
  }
  const allowance = await deps.allowance(person.userId);
  if (!allowance) return json(503, { error: "unavailable" });
  if (action === "set_voice") return await setVoice(req, deps, person.userId, allowance);

  if (action === "transcribe" || action === "speak") {
    const place = await deps.claim(person.userId, action === "transcribe" ? "dictation" : "speech", allowance.unlimited);
    if (place.state !== "taken") return place.state === "busy" ? json(429, { error: "busy" }) : json(503, { error: "unavailable" });
    const turn: Turn = { written: Promise.resolve() };
    try {
      // The minutes are read again once the place is ours: what finished a moment ago is counted.
      const current = await deps.allowance(person.userId);
      if (!current) return json(503, { error: "unavailable" });
      if (current.unlimited) {
        const stopped = await deps.stopped(person.userId);
        if (stopped !== false) return stopped ? json(403, { error: "cost_cap" }) : json(503, { error: "unavailable" });
      }
      return action === "transcribe" ? await transcribe(req, deps, person.userId, current, turn) : await speak(req, deps, person, current, turn);
    } finally {
      deps.keepAlive(turn.written.catch(() => {}).then(place.release));
    }
  }
  const left = remaining(allowance);
  const premium = allowance.tier === "premium";
  // The voice is the conversation's own: the app says which conversation it is looking at.
  const asked = new URL(req.url).searchParams.get("conversation") ?? "";
  const chosen = premium && UUID.test(asked) ? await deps.voiceChoice(person.userId, asked).catch(() => null) : null;
  return json(200, {
    dictation: {
      available: allowance.allowed,
      reason: allowance.reason,
      remainingSeconds: left,
      maxRecordingSeconds: Math.min(MAX_DICTATION_SECONDS, left ?? MAX_DICTATION_SECONDS),
    },
    speech: { available: premium && allowance.allowed, reason: premium ? allowance.reason : "not_in_plan" },
    // The voice of Stacy: only the premium plan chooses, for each conversation; the others always have the main one.
    // «chosen» is false until the person decided (or put it off) in this conversation: the app asks at the first «Слушать».
    voice: {
      canChoose: premium,
      current: voiceOption(chosen).id,
      chosen: chosen !== null && isVoiceId(chosen),
    },
    // For the counter in the cabinet and the notice before the end. A plan without voice has no counter.
    minutes: allowance.limit_seconds === 0 ? null : {
      unlimited: allowance.limit_seconds === null,
      limitSeconds: allowance.limit_seconds,
      planSecondsLeft: planLeft(allowance),
      packSecondsLeft: packLeft(allowance),
    },
  });
}
