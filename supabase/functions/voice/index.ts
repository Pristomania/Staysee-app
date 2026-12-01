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
  DEFAULT_VOICE,
  speakPart,
  transcribeRussian,
} from "../_shared/voice/cloudruVoice.ts";
import { handleVoice, type VoiceAllowance, type VoiceDeps, voiceSwitchedOn } from "../_shared/voice/service.ts";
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
  transcribe: (recording) => transcribeRussian(recording, { apiKey: apiKey() }),
  async speak(part, onAudio, signal) {
    const key = apiKey();
    const socket = await openWebSocket(await openTlsStream(CLOUDRU_VOICE_HOST), {
      host: CLOUDRU_VOICE_HOST,
      path: CLOUDRU_REALTIME_PATH,
      headers: { Authorization: `Bearer ${key}` },
    });
    const stop = () => socket.close();
    signal.addEventListener("abort", stop, { once: true });
    try {
      if (signal.aborted) return;
      await speakPart(socket, part, DEFAULT_VOICE, onAudio);
    } finally {
      signal.removeEventListener("abort", stop);
      socket.close();
    }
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
