/**
 * A look back over one conversation: «Итоги месяца» (premium, asked by a button) and, with {kind: "trial"}, «Твои итоги
 * и открытия» when the free messages are out (asked by the app). The answer comes at once, the text is made after it (up
 * to a few minutes) and saved by the server. {action: "status"} says where it stands.
 */
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { APPROVED_MODEL_DEEPSEEK_V4_PRO_CLOUDRU } from "../_shared/approvedModels.ts";
import { resolveVerifiedChatUser } from "../_shared/authUser.ts";
import { buildChatModelParameters } from "../_shared/chatModelParameters.ts";
import { checkConversationAccess } from "../_shared/conversationAccess.ts";
import { checkRateLimit, makeServiceClient } from "../_shared/cost.ts";
import { withConnectRetry } from "../_shared/connectRetry.ts";
import { CLOUDRU_API_KEY_ENV, CLOUDRU_BASE_URL } from "../_shared/modelHost.ts";
import { makeMonthSummary, MONTH_LOOK_BACK, type OwnMessage, type SummaryChatMessage, TRIAL_REPORT } from "../_shared/monthSummary.ts";
import { claimPaidWork, paidWorkStopped } from "../_shared/paidWork.ts";
import { isFeatureAvailable } from "../_shared/plans.ts";
import { sendProviderAlertSafely } from "../_shared/providerAlert.ts";
import { buildUsageLogRow, logOpenRouterUsage } from "../_shared/usageAnalytics.ts";

/** The function runtime keeps the work given to it going after the response has left. */
declare const EdgeRuntime: { waitUntil(work: Promise<unknown>): void };

/** The model of the replies, on Cloud.ru, thinking as in the trial the owner approved. */
const SUMMARY_MODEL = APPROVED_MODEL_DEEPSEEK_V4_PRO_CLOUDRU;
const CALL_TIMEOUT_MS = 170_000;
/**
 * The whole work, a correction included. The server may give a worker to a new request until half of its 400 s have
 * passed, so about 200 s are what is surely left after an answer (checked on the server on 29.11.2026: work outlives
 * its request). A run that is cut off anyway is counted as failed after ten minutes (migration 122).
 */
const WORK_MS = 185_000;
const PAGE = 1000;

/** The database functions and the cost label of each kind of look back (migrations 122 and 125). */
const JOBS = {
  month: { state: "month_summary_state", claim: "claim_month_summary", finish: "finish_month_summary", fail: "fail_month_summary", callKind: "month_summary" },
  trial: { state: "trial_report_state", claim: "claim_trial_report", finish: "finish_trial_report", fail: "fail_trial_report", callKind: "trial_report" },
} as const;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

const respond = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return respond(405, { error: "method_not_allowed" });

  try {
    const request = await req.json() as { conversationId?: string; userId?: string; action?: string; kind?: string; pending?: string };
    const trial = request.kind === "trial";
    const job = JOBS[trial ? "trial" : "month"];
    const variant = trial ? TRIAL_REPORT : MONTH_LOOK_BACK;
    const conversationId = request.conversationId?.trim();
    if (!conversationId) return respond(400, { error: "conversationId required" });

    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
    if (!supabaseUrl || !supabaseAnonKey) return respond(503, { error: "service_unavailable" });

    const verifiedUser = await resolveVerifiedChatUser({
      authorizationHeader: req.headers.get("Authorization"),
      requestedUserId: request.userId?.trim(),
      getUser: async (token) => {
        const authClient = createClient(supabaseUrl, supabaseAnonKey, {
          auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
        });
        const { data, error } = await authClient.auth.getUser(token);
        return { user: data.user, error };
      },
    });
    if (!verifiedUser.ok) return respond(verifiedUser.status, { error: verifiedUser.reason });
    const userId = verifiedUser.userId;

    const userSupabase = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: `Bearer ${verifiedUser.authToken}` } },
    });

    const rate = await checkRateLimit(userSupabase, userId);
    const access = await checkConversationAccess(userSupabase, conversationId);
    if (!access?.allowed) {
      return respond(access ? 403 : 503, { error: access ? "not_in_plan" : "access_check_unavailable" });
    }
    // The month summary is the premium plan's. Whom the report at the end of the free messages is due to, the database
    // says (migration 125).
    if (!trial && !(access.paidFeatures && (rate.unlimited === true || isFeatureAvailable(rate.tier, "monthSummary")))) {
      return respond(403, { error: "not_in_plan", feature: "monthSummary" });
    }

    const { data: conv, error: convErr } = await userSupabase
      .from("conversations")
      .select("id")
      .eq("id", conversationId)
      .eq("user_id", userId)
      .maybeSingle();
    if (convErr || !conv) return respond(404, { error: "conversation_not_found" });

    const service = makeServiceClient();
    if (request.action === "status") {
      const { data, error } = await service.rpc(job.state, { p_user_id: userId, p_conversation_id: conversationId });
      return error || !data ? respond(503, { error: "unavailable" }) : respond(200, data as Record<string, unknown>);
    }

    // The report arrives exactly when the person can send nothing more.
    if (!trial && !rate.allowed) return respond(429, { error: rate.reason ?? "rate_limit" });

    const since = (variant.windowDays === null ? new Date(0) : new Date(Date.now() - variant.windowDays * 24 * 3_600_000)).toISOString();
    const own: OwnMessage[] = [];
    // Page by page: the database gives at most a thousand rows at a time.
    for (let from = 0; from < PAGE * 10; from += PAGE) {
      const { data, error } = await userSupabase
        .from("messages")
        .select("content, created_at")
        .eq("conversation_id", conversationId)
        .eq("sender", "user")
        .gte("created_at", since)
        .order("created_at", { ascending: true })
        .order("id", { ascending: true })
        .range(from, from + PAGE - 1);
      if (error) return respond(503, { error: "unavailable" });
      for (const row of data ?? []) {
        const content = String(row.content ?? "").trim();
        if (content) own.push({ content, createdAt: String(row.created_at) });
      }
      if ((data ?? []).length < PAGE) break;
    }
    // The thirtieth message goes along with the asking: the app saves it only after its reply (trialStart.ts).
    if (trial && typeof request.pending === "string") {
      const content = request.pending.trim().slice(0, 10_000);
      if (content && own.at(-1)?.content !== content) own.push({ content, createdAt: new Date().toISOString() });
    }
    if (own.length < variant.minMessages) {
      return respond(200, { state: "too_little", needed: variant.minMessages });
    }

    // The report of a free person is made once and costs little: the money ceiling does not take it away.
    const stopped = trial ? false : await paidWorkStopped(service, userId);
    if (stopped !== false) return stopped ? respond(429, { error: "rate_limit" }) : respond(503, { error: "unavailable" });
    const work = await claimPaidWork(service, userId, "month", { unlimited: rate.unlimited === true });
    if (work.state !== "taken") return work.state === "busy" ? respond(429, { error: "busy" }) : respond(503, { error: "unavailable" });

    const { data: claim, error: claimError } = await service.rpc(job.claim, { p_user_id: userId, p_conversation_id: conversationId });
    const run = claim as { state?: string; runId?: string; nextAt?: string } | null;
    if (claimError || run?.state !== "claimed" || !run.runId) {
      await work.release();
      return claimError || !run?.state ? respond(503, { error: "unavailable" }) : respond(200, run);
    }
    const runId = run.runId;

    const costs: Promise<unknown>[] = [];
    const deadline = Date.now() + WORK_MS;
    const ask = async (messages: SummaryChatMessage[]): Promise<string> => {
      const apiKey = Deno.env.get(CLOUDRU_API_KEY_ENV) ?? "";
      if (!apiKey) throw new Error("no_key");
      const answer = await withConnectRetry(fetch)(`${CLOUDRU_BASE_URL}/chat/completions`, {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          model: SUMMARY_MODEL,
          messages,
          max_tokens: 12_000,
          ...(variant.thinking ? { temperature: 0.3 } : buildChatModelParameters(SUMMARY_MODEL, 0.3)),
        }),
        signal: AbortSignal.timeout(Math.max(1, Math.min(CALL_TIMEOUT_MS, deadline - Date.now()))),
      });
      if (!answer.ok) {
        // No money or a refused key: the owner is told.
        if (answer.status === 402 || answer.status === 401 || answer.status === 403) {
          await sendProviderAlertSafely(answer.status === 402 ? "balance_empty" : "key_rejected");
        }
        throw new Error(`model_http_${answer.status}`);
      }
      const data = await answer.json();
      const promptTokens = Number(data.usage?.prompt_tokens) || 0;
      const completionTokens = Number(data.usage?.completion_tokens) || 0;
      // The owner's rule: every paid call is written down, also one whose answer is thrown away.
      costs.push(logOpenRouterUsage(service, buildUsageLogRow({
        userId,
        conversationId,
        model: SUMMARY_MODEL,
        promptTokens,
        completionTokens,
        usage: { total_tokens: Number(data.usage?.total_tokens) || promptTokens + completionTokens },
        memoryTokens: 0,
        summaryTokens: 0,
        callKind: job.callKind,
      })));
      if (data.choices?.[0]?.finish_reason !== "stop") throw new Error("model_incomplete");
      return String(data.choices[0].message?.content ?? "");
    };

    EdgeRuntime.waitUntil((async () => {
      try {
        const summary = await makeMonthSummary(own, ask, Date.now, variant);
        const { error } = await service.rpc(job.finish, { p_run_id: runId, p_content: summary });
        if (error) throw new Error(`save_failed ${error.code ?? ""}`);
      } catch (e) {
        console.error(`[month-summary] ${job.callKind} not made:`, e instanceof Error ? e.message : "unknown");
        await service.rpc(job.fail, { p_run_id: runId });
      } finally {
        await Promise.allSettled(costs);
        await work.release();
      }
    })());

    return respond(202, { state: "running" });
  } catch (e) {
    console.error("[month-summary]", e instanceof Error ? e.message : "unknown");
    return respond(500, { error: "internal" });
  }
});
