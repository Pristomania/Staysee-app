import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { checkConversationAccess } from "../_shared/conversationAccess.ts";
import { checkRateLimit, CALM_ERRORS, makeServiceClient } from "../_shared/cost.ts";
import { APPROVED_MODEL_DEEPSEEK_V4_PRO_CLOUDRU } from "../_shared/approvedModels.ts";
import { CLOUDRU_API_KEY_ENV, CLOUDRU_BASE_URL } from "../_shared/modelHost.ts";
import { buildUsageLogRow, logOpenRouterUsage } from "../_shared/usageAnalytics.ts";
import { generateWeeklyReflectionText } from "../_shared/weeklyReflection.ts";
import { resolveVerifiedChatUser } from "../_shared/authUser.ts";
import { isFeatureAvailable } from "../_shared/plans.ts";
import { claimPaidWork, type PaidWork, paidWorkStopped, reflectionAllowed } from "../_shared/paidWork.ts";

/** The function runtime keeps the work given to it going after the response has left. */
declare const EdgeRuntime: { waitUntil(work: Promise<unknown>): void };

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

/** The model of the replies, on Cloud.ru: the reflection is read by the person like a reply. */
const REFLECTION_MODEL = APPROVED_MODEL_DEEPSEEK_V4_PRO_CLOUDRU;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "method_not_allowed" }), {
      status: 405,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  // The place this request holds while it spends money (paidWork.ts); given back whatever happens.
  let paidWork: Extract<PaidWork, { state: "taken" }> | null = null;
  // The next look back is counted from the cost records, so the place is given back after this one is written.
  let costWritten: Promise<unknown> = Promise.resolve();

  try {
    const body = await req.json() as { conversationId?: string; userId?: string };
    const conversationId = body.conversationId?.trim();
    const requestedUserId = body.userId?.trim();

    if (!conversationId) {
      return new Response(JSON.stringify({ error: "conversationId required" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const authorizationHeader = req.headers.get("Authorization");
    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";

    if (!supabaseUrl || !supabaseAnonKey) {
      return new Response(JSON.stringify({ error: "service_unavailable" }), {
        status: 503,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const verifiedUser = await resolveVerifiedChatUser({
      authorizationHeader,
      requestedUserId,
      getUser: async (token) => {
        const authClient = createClient(supabaseUrl, supabaseAnonKey, {
          auth: {
            persistSession: false,
            autoRefreshToken: false,
            detectSessionInUrl: false,
          },
        });

        const { data, error } = await authClient.auth.getUser(token);

        return {
          user: data.user,
          error,
        };
      },
    });

    if (!verifiedUser.ok) {
      return new Response(JSON.stringify({ error: verifiedUser.reason }), {
        status: verifiedUser.status,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const userId = verifiedUser.userId;
    const authToken = verifiedUser.authToken;

    const userSupabase = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: `Bearer ${authToken}` } },
    });

    const rate = await checkRateLimit(userSupabase, userId);
    const access = await checkConversationAccess(userSupabase,conversationId);
    if (!access?.allowed || !access.paidFeatures) return new Response(JSON.stringify({error:access ? 'not_in_plan' : 'access_check_unavailable',text:null}),{
      status:access ? 403 : 503,headers:{...corsHeaders,'Content-Type':'application/json'},
    });
    if (!rate.allowed) {
      return new Response(
        JSON.stringify({ error: rate.reason ?? "rate_limit", text: null }),
        { status: 429, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // The weekly reflection is part of the conversation dynamics, which the free plan does not have.
    if (!isFeatureAvailable(rate.tier, "conversationDynamics")) {
      return new Response(
        JSON.stringify({ error: "not_in_plan", feature: "conversationDynamics", text: null }),
        { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const { data: conv, error: convErr } = await userSupabase
      .from("conversations")
      .select("id, title")
      .eq("id", conversationId)
      .eq("user_id", userId)
      .maybeSingle();

    if (convErr || !conv) {
      return new Response(JSON.stringify({ error: "conversation_not_found" }), {
        status: 404,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Every look back is paid for: one at a time, only a few a day, and not past the money ceiling.
    const refuse = (status: number, error: string) =>
      new Response(JSON.stringify({ error, text: null }), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    const work = await claimPaidWork(makeServiceClient(), userId, "reflection", { unlimited: rate.unlimited === true });
    if (work.state !== "taken") return work.state === "busy" ? refuse(429, "rate_limit") : refuse(503, "unavailable");
    paidWork = work;
    const stopped = await paidWorkStopped(makeServiceClient(), userId);
    if (stopped !== false) return stopped ? refuse(429, "rate_limit") : refuse(503, "unavailable");
    if (!(await reflectionAllowed(makeServiceClient(), userId, conversationId))) return refuse(429, "rate_limit");

    const { text, generated, unavailable } = await generateWeeklyReflectionText(
      userSupabase,
      {
        conversationId,
        conversationTitle: conv.title ?? null,
      },
      {
        baseUrl: CLOUDRU_BASE_URL,
        model: REFLECTION_MODEL,
        apiKey: Deno.env.get(CLOUDRU_API_KEY_ENV) ?? "",
      },
      // The owner's rule: every paid call is written down.
      (usage) => {
        costWritten = logOpenRouterUsage(makeServiceClient(), buildUsageLogRow({
          userId,
          conversationId,
          model: REFLECTION_MODEL,
          promptTokens: usage.promptTokens,
          completionTokens: usage.completionTokens,
          usage: { total_tokens: usage.totalTokens },
          memoryTokens: 0,
          summaryTokens: 0,
          callKind: "weekly_reflection",
        }));
        EdgeRuntime.waitUntil(costWritten);
      },
    );

    // The model could not be asked: no canned text goes to the app to be saved as a reflection (03.12.2026).
    if (unavailable) return refuse(503, "unavailable");

    return new Response(
      JSON.stringify({ text, generated }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (e) {
    console.error("[weekly-reflection]", e);
    return new Response(
      JSON.stringify({ error: "internal", text: CALM_ERRORS.unavailable }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } finally {
    const held = paidWork;
    if (held) EdgeRuntime.waitUntil(Promise.allSettled([costWritten]).then(() => held.release()));
  }
});
