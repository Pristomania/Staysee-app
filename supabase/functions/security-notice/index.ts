/**
 * The server's daily reading of its journals (scripts/security-watch.mjs) POSTs what it found here, with the header
 * X-Health-Secret matching MEMORY_HEALTH_SECRET; the owner gets one message in Telegram and by e-mail.
 * The same reading also counts the days left to the term of the keys of the model hosts and sends them here as { keys: [...] } (03.12.2026).
 */
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { authorizeMemoryV3HealthRequest } from "../_shared/memoryV3/healthCheck.ts";
import { deliverToOwner } from "../_shared/ownerAlert.ts";
import { ownerChannels } from "../_shared/providerAlert.ts";
import { composeKeyExpiryNotice, composeSecurityHello, composeSecurityNotice, parseFindings, parseKeyReminders } from "../_shared/securityNotice.ts";

function respond(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return respond(405, { error: "method_not_allowed" });
  const authorization = authorizeMemoryV3HealthRequest(req.headers.get("X-Health-Secret"), Deno.env.get("MEMORY_HEALTH_SECRET"));
  if (authorization === "not_configured") return respond(503, { error: "not_configured" });
  if (authorization !== "ok") return respond(401, { error: "unauthorized" });

  const body = await req.json().catch(() => null) as { test?: unknown } | null;
  const findings = parseFindings(body);
  const keys = findings ? null : parseKeyReminders(body);
  if (!findings && !keys && body?.test !== true) return respond(400, { error: "bad_request" });
  const text = findings ? composeSecurityNotice(findings, new Date()) : keys ? composeKeyExpiryNotice(keys, new Date()) : composeSecurityHello(new Date());
  const channels = ownerChannels(text);
  if (channels.length === 0) return respond(503, { error: "no_channel" });
  try {
    await deliverToOwner(channels);
    return respond(200, { sent: true });
  } catch {
    console.error("[security-notice] not delivered");
    return respond(502, { sent: false });
  }
});
