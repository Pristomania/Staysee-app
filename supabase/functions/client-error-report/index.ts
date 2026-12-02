/**
 * Receives error reports from the app on the person's phone or computer (migration 154). The logic is in
 * _shared/clientErrorHandler.ts; this file only connects it to the database and to the owner's channels.
 */
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { handleClientErrorReport, type KeepResult } from "../_shared/clientErrorHandler.ts";
import { deliverToOwner } from "../_shared/ownerAlert.ts";
import { ownerChannels } from "../_shared/providerAlert.ts";

const url = Deno.env.get("SUPABASE_URL") ?? "";
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const db = url && serviceKey ? createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } }) : null;

Deno.serve((req) =>
  handleClientErrorReport(req, {
    keep: async (report, device) => {
      if (!db) throw new Error("misconfigured");
      const { data, error } = await db.rpc("report_client_error", { p_report: report, p_device: device });
      if (error || !data) throw new Error("report_failed");
      return data as KeepResult;
    },
    tellOwner: async (text) => {
      const channels = ownerChannels(text);
      if (channels.length > 0) await deliverToOwner(channels);
    },
    now: () => new Date(),
  })
);
