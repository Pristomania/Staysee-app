/**
 * StaySee — Backfill conversation_summary for existing conversations.
 *
 * Invoke with the server key or BACKFILL_SECRET (admin/ops only), see _shared/opsAuth.ts.
 * POST { batchSize?: number, cursor?: string, dryRun?: boolean }
 *
 * Returns { processed, results, nextCursor, done }
 */

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { makeServiceClient } from "../_shared/cost.ts";
import { isOpsRequest } from "../_shared/opsAuth.ts";
import { buildOpenRouterUtilityModelConfig } from "../_shared/approvedModels.ts";
import {
  BACKFILL_CONVERSATIONS_PER_RUN,
  backfillOneConversation,
  countConversationMessages,
  fetchConversationById,
  fetchConversationsNeedingBackfill,
  type BackfillResult,
} from "../_shared/backfillMemory.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type, Authorization, X-Backfill-Secret, Apikey",
};

const SUMMARY_MODEL = buildOpenRouterUtilityModelConfig({
  envKey: "STAYSEE_SUMMARY_MODEL",
  title: "StaySee Backfill",
});

interface RequestBody {
  batchSize?: number;
  /** ISO last_message_at cursor for pagination */
  cursor?: string | null;
  dryRun?: boolean;
  /** Force rebuild for one conversation (ignores skip / empty-summary filters). */
  conversationId?: string;
  force?: boolean;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "POST only" }), {
      status: 405,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  if (!isOpsRequest(req, { serviceKey: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"), opsSecret: Deno.env.get("BACKFILL_SECRET") })) {
    return new Response(JSON.stringify({ error: "unauthorized" }), {
      status: 401,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const apiKey = Deno.env.get(SUMMARY_MODEL.envKey);
  if (!apiKey) {
    return new Response(JSON.stringify({ error: "missing OPENROUTER_API_KEY" }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  let body: RequestBody = {};
  try {
    body = await req.json();
  } catch {
    body = {};
  }

  const forcedId = body.conversationId?.trim();

  const batchSize = Math.min(
    Math.max(1, body.batchSize ?? BACKFILL_CONVERSATIONS_PER_RUN),
    20
  );
  const dryRun = body.dryRun === true;
  const cursor = body.cursor ?? null;

  const supabase = makeServiceClient();

  const model = {
    baseUrl: SUMMARY_MODEL.baseUrl,
    model: SUMMARY_MODEL.model,
    apiKey,
    extraHeaders: SUMMARY_MODEL.extraHeaders,
  };

  if (forcedId) {
    const conversation = await fetchConversationById(supabase, forcedId);
    if (!conversation) {
      return new Response(
        JSON.stringify({
          processed: 0,
          forced: true,
          conversationId: forcedId,
          error: "conversation_not_found",
          results: [],
          done: true,
        }),
        { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    let result: BackfillResult;
    if (dryRun) {
      const messageCount = await countConversationMessages(supabase, conversation.id);
      result = {
        conversationId: conversation.id,
        status: "skipped",
        messagesFound: messageCount,
        forced: true,
      };
    } else {
      result = await backfillOneConversation(supabase, model, conversation, {
        force: true,
      });
    }

    console.log(
      `[backfill] forced id=${conversation.id} messages=${result.messagesFound ?? result.messageCount} summary=${result.summaryGenerated} saved=${result.saved} status=${result.status}`
    );

    return new Response(
      JSON.stringify({
        processed: 1,
        forced: true,
        conversationId: conversation.id,
        ok: result.status === "ok" ? 1 : 0,
        failed: result.status === "failed" ? 1 : 0,
        skipped: result.status === "skipped" ? 1 : 0,
        dryRun,
        results: [result],
        nextCursor: null,
        done: true,
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }

  const conversations = await fetchConversationsNeedingBackfill(
    supabase,
    batchSize,
    cursor
  );

  if (conversations.length === 0) {
    return new Response(
      JSON.stringify({
        processed: 0,
        results: [],
        nextCursor: null,
        done: true,
        message: "no conversations need backfill",
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }

  const results: BackfillResult[] = [];

  if (dryRun) {
    for (const c of conversations) {
      results.push({ conversationId: c.id, status: "skipped" });
    }
  } else {
    for (const c of conversations) {
      const result = await backfillOneConversation(supabase, model, c);
      results.push(result);
    }
  }

  const last = conversations[conversations.length - 1];
  const { data: lastRow } = await supabase
    .from("conversations")
    .select("last_message_at")
    .eq("id", last.id)
    .maybeSingle();

  const nextCursor = lastRow?.last_message_at ?? null;
  const moreNeeded = dryRun
    ? conversations.length > 0
    : (await fetchConversationsNeedingBackfill(supabase, 1, nextCursor)).length > 0;
  const done = !moreNeeded;

  const ok = results.filter((r) => r.status === "ok").length;
  const failed = results.filter((r) => r.status === "failed").length;
  const skipped = results.filter((r) => r.status === "skipped").length;

  console.log(
    `[backfill] batch ok=${ok} failed=${failed} skipped=${skipped} dryRun=${dryRun}`
  );

  return new Response(
    JSON.stringify({
      processed: conversations.length,
      ok,
      failed,
      skipped,
      dryRun,
      results,
      nextCursor,
      done,
      hint: done
        ? "complete"
        : `call again with cursor: ${JSON.stringify(nextCursor)}`,
    }),
    { headers: { ...corsHeaders, "Content-Type": "application/json" } }
  );
});
