/**
 * Voice on Cloud.ru: POST ?action=status | transcribe | speak. The rules are in _shared/voice/service.ts; here only the
 * database, Cloud.ru and the runtime. Nothing of a recording or a text reaches a log.
 */
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

import { resolveVerifiedChatUser } from "../_shared/authUser.ts";
import { checkConversationAccess } from "../_shared/conversationAccess.ts";
import { makeServiceClient } from "../_shared/cost.ts";
import { CLOUDRU_API_KEY_ENV } from "../_shared/modelHost.ts";
import { claimPaidWork, paidWorkStopped } from "../_shared/paidWork.ts";
import { sendProviderAlertSafely } from "../_shared/providerAlert.ts";
import {
  CLOUDRU_REALTIME_PATH,
  CLOUDRU_VOICE_HOST,
  CloudruVoiceError,
  speakPart,
  transcribeRussian,
} from "../_shared/voice/cloudruVoice.ts";
import { YANDEX_SPEECH_KEY_ENV, speakPartOnYandex, transcribeOnYandex } from "../_shared/voice/yandexVoice.ts";
import type { VoiceOption } from "../_shared/voice/voiceCatalog.ts";
import { isHostFailure } from "../_shared/yandexRoute.ts";
import { handleVoice, type VoiceAllowance, type VoiceDeps, voiceSwitchedOn } from "../_shared/voice/service.ts";
import { describeVoiceFailure } from "../_shared/voice/failureNote.ts";
import { openWithOneMoreTry } from "../_shared/voice/socketRetry.ts";
import { openTlsStream } from "../_shared/voice/tlsStream.ts";
import { openWebSocket } from "../_shared/voice/webSocket.ts";

/** The function runtime keeps the work given to it going after the response has left. */
declare const EdgeRuntime: { waitUntil(work: Promise<unknown>): void };

const url = Deno.env.get("SUPABASE_URL") ?? "";
const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";

function userClient(token?: string) {
  return createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    ...(token ? { global: { headers: { Authorization: `Bearer ${token}` } } } : {}),
  });
}

function apiKey(): string {
  const key = Deno.env.get(CLOUDRU_API_KEY_ENV);
  if (!key) throw new Error("no_voice_key");
  return key;
}

// ── The reserve on Yandex (03.12.2026) ───────────────────────────────────────
// When Cloud.ru does not answer (an error of the host, silence, a refusal of the key or the money), dictation and «Слушать» go to Yandex
// SpeechKit; the voice of the person is replaced by the reserve of the same voice (voiceCatalog.ts). Never for a recording or a text that is
// itself at fault, and a part of a reading is taken over only before any sound of it came, so one part never has two voices.

/** After a failure of Cloud.ru it is left alone for a minute, so that every part of a reading does not wait for it first. */
const CLOUDRU_LEFT_ALONE_MS = 60_000;
let cloudruLeftUntil = 0;

const speechKey = (): string | null => Deno.env.get(YANDEX_SPEECH_KEY_ENV) || null;
const cloudruLeftAlone = (): boolean => Date.now() < cloudruLeftUntil && speechKey() !== null;

/** Whether a failure is the host's: then the reserve is asked. A bad recording or a bad request (4xx) is not. */
function hostTrouble(error: unknown): boolean {
  if (error instanceof CloudruVoiceError) return isHostFailure(error.status === undefined ? { networkError: true } : { status: error.status });
  return true;
}

async function noteCloudruTrouble(error: unknown): Promise<void> {
  cloudruLeftUntil = Date.now() + CLOUDRU_LEFT_ALONE_MS;
  const status = error instanceof CloudruVoiceError ? error.status : undefined;
  // The key or the money: the owner is told, as before, even though the reserve answers.
  if (status === 401 || status === 402 || status === 403) await sendProviderAlertSafely("voice_refused");
}

/** One part spoken by Cloud.ru, in the voice of the person. */
async function speakOnCloudru(part: string, voice: VoiceOption, onAudio: (audio: Uint8Array) => void, signal: AbortSignal): Promise<void> {
  const key = apiKey();
  // Cloud.ru now and then resets a fresh connection before any answer; one more try, a whole new connection, before the reserve is asked.
  const socket = await openWithOneMoreTry(
    async () => openWebSocket(await openTlsStream(CLOUDRU_VOICE_HOST), {
      host: CLOUDRU_VOICE_HOST,
      path: CLOUDRU_REALTIME_PATH,
      headers: { Authorization: `Bearer ${key}` },
    }),
    { signal },
  );
  const stop = () => socket.close();
  signal.addEventListener("abort", stop, { once: true });
  try {
    if (signal.aborted) return;
    await speakPart(socket, part, voice.cloudru, onAudio);
  } finally {
    signal.removeEventListener("abort", stop);
    socket.close();
  }
}

const deps: VoiceDeps = {
  async authenticate(authorization) {
    const verified = await resolveVerifiedChatUser({
      authorizationHeader: authorization,
      requestedUserId: undefined,
      getUser: async (token) => {
        const { data, error } = await userClient().auth.getUser(token);
        return { user: data.user, error };
      },
    });
    if (verified.ok) return { userId: verified.userId, token: verified.authToken };
    return verified.status === 503 ? "unavailable" : null;
  },
  switchedOn: (userId) => voiceSwitchedOn(Deno.env.get("STAYSEE_VOICE_ACCOUNTS"), userId),
  async allowance(userId) {
    const { data, error } = await makeServiceClient().rpc("voice_allowance", { p_user_id: userId });
    if (error || !data) {
      console.error("[voice] allowance:", error?.code ?? "empty");
      return null;
    }
    return data as VoiceAllowance;
  },
  claim: (userId, kind, unlimited) => claimPaidWork(makeServiceClient(), userId, kind, { unlimited }),
  stopped: (userId) => paidWorkStopped(makeServiceClient(), userId),
  // Read under the person's own rights: the database shows only their own messages.
  async loadReply(person, messageId) {
    const client = userClient(person.token);
    const { data, error } = await client.from("messages").select("content, sender, conversation_id").eq("id", messageId).maybeSingle();
    if (error) return null;
    if (!data || data.sender !== "ai" || typeof data.content !== "string") return "not_found";
    const access = await checkConversationAccess(client, data.conversation_id);
    if (!access) return null;
    if (!access.allowed) return "locked";
    return { content: data.content, conversationId: data.conversation_id };
  },
  async transcribe(recording) {
    let cloudruError: unknown = null;
    if (!cloudruLeftAlone()) {
      try {
        const text = await transcribeRussian(recording, { apiKey: apiKey() });
        cloudruLeftUntil = 0;
        return { text, host: "cloudru" };
      } catch (error) {
        console.error("[voice] cloudru failed (dictation):", describeVoiceFailure(error));
        const key = speechKey();
        if (!key || !hostTrouble(error)) throw error;
        cloudruError = error;
        await noteCloudruTrouble(error);
      }
    }
    try {
      return { text: await transcribeOnYandex(recording, { apiKey: speechKey() ?? "" }), host: "yandex" };
    } catch (error) {
      // The root of the trouble is Cloud.ru's: it is what the service reports to the owner.
      throw cloudruError ?? error;
    }
  },
  async speak(part, voice, onAudio, signal) {
    let cloudruError: unknown = null;
    if (!cloudruLeftAlone()) {
      let heard = false;
      try {
        await speakOnCloudru(part, voice, (audio) => { heard = true; onAudio(audio, "cloudru"); }, signal);
        cloudruLeftUntil = 0;
        return;
      } catch (error) {
        console.error("[voice] cloudru failed (speech):", describeVoiceFailure(error));
        if (heard || signal.aborted || !speechKey() || !hostTrouble(error)) throw error;
        cloudruError = error;
        await noteCloudruTrouble(error);
      }
    }
    try {
      await speakPartOnYandex(part, voice.reserve, { apiKey: speechKey() ?? "", signal, onAudio: (audio) => onAudio(audio, "yandex") });
    } catch (error) {
      throw cloudruError ?? error;
    }
  },
  // The voice of one conversation (premium): a plain table that only this function reads and writes (migration 157).
  async voiceChoice(userId, conversationId) {
    const { data, error } = await makeServiceClient().from("conversation_voices").select("voice").eq("conversation_id", conversationId).eq("user_id", userId).maybeSingle();
    if (error) {
      console.error("[voice] choice:", error.code);
      return null;
    }
    return typeof data?.voice === "string" ? data.voice : null;
  },
  async saveVoiceChoice(userId, conversationId, voice) {
    const client = makeServiceClient();
    // Only the person's own conversation can get a voice: the service key sees every row, so the owner is checked here.
    const own = await client.from("conversations").select("id").eq("id", conversationId).eq("user_id", userId).maybeSingle();
    if (own.error) {
      console.error("[voice] conversation:", own.error.code);
      return "failed";
    }
    if (!own.data) return "not_found";
    const { error } = await client.from("conversation_voices").upsert({ conversation_id: conversationId, user_id: userId, voice, updated_at: new Date().toISOString() });
    if (error) console.error("[voice] choice not kept:", error.code);
    return error ? "failed" : "saved";
  },
  async reserveUsed() {
    await sendProviderAlertSafely("voice_switched");
  },
  // The database writes the cost and takes the seconds above the plan's minutes from the bought ones (migration 117).
  async writeCost(cost) {
    const { error } = await makeServiceClient().rpc("record_voice_usage", {
      p_user_id: cost.userId,
      p_conversation_id: cost.conversationId,
      p_call_kind: cost.callKind,
      p_model: cost.model,
      p_cost: cost.costUsd,
      p_seconds: cost.audioSeconds,
      p_latency_ms: cost.latencyMs,
    });
    if (error) console.error("[voice] cost not written:", error.code);
  },
  async refused() {
    await sendProviderAlertSafely("voice_refused");
  },
  keepAlive(work) {
    const settled = work.catch(() => console.error("[voice] background work failed"));
    EdgeRuntime.waitUntil(settled);
  },
};

Deno.serve(async (req) => {
  try {
    return await handleVoice(req, deps);
  } catch (error) {
    console.error("[voice]", error instanceof Error ? error.name : "unknown");
    return new Response(JSON.stringify({ error: "internal" }), {
      status: 500,
      headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" },
    });
  }
});
