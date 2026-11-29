import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createClient } from "@supabase/supabase-js";

// The public key is in the site's code: anyone on the internet has it. It must run nothing that works with the owner's
// rights (migration 118). Rights are refused before any argument is looked at, so no data is needed here.

const NOBODY = "00000000-0000-4000-8000-000000000000";

const closed: Array<[string, Record<string, unknown>]> = [
  ["admin_overview", {}],
  ["admin_people", {}],
  ["admin_person_card", { p_user_id: NOBODY }],
  ["admin_costs", { p_since: "2026-01-01", p_until: "2026-02-01" }],
  ["admin_errors", { p_since: "2026-01-01" }],
  ["admin_restore_resource", { p_admin_id: NOBODY, p_user_id: NOBODY }],
  ["grant_message_pack", { p_user_id: NOBODY, p_payment_ref: "x" }],
  ["grant_voice_pack", { p_user_id: NOBODY, p_payment_ref: "x" }],
  ["set_user_plan", { p_user_id: NOBODY, p_tier: "premium" }],
  ["reserve_ai_request", { p_user_id: NOBODY }],
  ["confirm_billing_live_order", { p_order_id: NOBODY, p_amount_kopecks: 1 }],
  ["load_memory_v3_lifecycle_viewer_items", { p_user_id: NOBODY }],
  ["load_memory_v3_dialogue_viewer_items_all", { p_user_id: NOBODY }],
  ["delete_all_memory_v3_lifecycle_data", { p_user_id: NOBODY }],
  ["get_memory_lifecycle_cost_by_users", { p_since: "2026-01-01" }],
  ["voice_allowance", { p_user_id: NOBODY }],
  ["attachment_allowance", { p_user_id: NOBODY }],
  ["export_my_conversation", { p_conversation_id: NOBODY }],
  ["list_my_conversations", {}],
];

describe("the public key runs no service function", { skip: !process.env.SUPABASE_ANON_KEY }, () => {
  const visitor = () => createClient(process.env.SUPABASE_URL as string, process.env.SUPABASE_ANON_KEY as string, { auth: { persistSession: false } });

  for (const [name, args] of closed) {
    it(`refuses ${name}`, async () => {
      const result = await visitor().rpc(name, args);
      assert.ok(result.error, `${name} answered the public key`);
      assert.match(`${result.error.code} ${result.error.message}`, /42501|permission denied|PGRST202|Could not find the function/i, `${name} refused for another reason: it ran`);
    });
  }

  it("refuses the report of costs by person", async () => {
    const result = await visitor().from("v_analytics_memory_lifecycle_cost_by_user").select("*").limit(1);
    assert.ok(result.error, "the report answered the public key");
  });
});
