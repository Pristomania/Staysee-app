/**
 * The report at the end of the free messages (migration 125) starts the moment the last of them is taken, while its
 * reply is still being made. The message is not saved yet (the app saves the pair after the reply), so it goes along.
 *
 * No imports: the cases run it in plain Node.
 */

interface RpcClient {
  rpc(name: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: unknown }>;
}

export async function startTrialReportIfDue(
  turn: { client: RpcClient; userId: string; conversationId: string; message: string; authToken: string; supabaseUrl: string; anonKey: string },
  fetchImpl: (url: string, init?: RequestInit) => Promise<Response> = fetch,
): Promise<boolean> {
  try {
    const { data, error } = await turn.client.rpc("trial_report_state", { p_user_id: turn.userId, p_conversation_id: turn.conversationId });
    const state = (data as { state?: unknown } | null)?.state;
    if (error || (state !== "available" && state !== "failed")) return false;
    const answer = await fetchImpl(`${turn.supabaseUrl}/functions/v1/month-summary`, {
      method: "POST",
      headers: { Authorization: `Bearer ${turn.authToken}`, apikey: turn.anonKey, "Content-Type": "application/json" },
      body: JSON.stringify({ conversationId: turn.conversationId, userId: turn.userId, action: "start", kind: "trial", pending: turn.message }),
      signal: AbortSignal.timeout(20_000),
    });
    await answer.body?.cancel().catch(() => {});
    if (!answer.ok) console.error(`[staysee-chat] trial report not started: HTTP ${answer.status}`);
    return answer.ok;
  } catch {
    // The app asks for it itself once the reply has come.
    console.error("[staysee-chat] trial report not started");
    return false;
  }
}
