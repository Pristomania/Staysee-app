import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

/** Legacy memory is an explicit compatibility exception and fails closed. */
export async function fetchLegacyMemoryCompatibilityEnabled(
  supabase: SupabaseClient,
  userId: string,
): Promise<boolean> {
  const { data, error } = await supabase
    .from("profiles")
    .select("legacy_memory_compat_enabled")
    .eq("id", userId)
    .maybeSingle();

  if (error) {
    console.warn("[profilePrefs] legacy memory compatibility unavailable");
    return false;
  }

  return data?.legacy_memory_compat_enabled === true;
}

/**
 * The profile value of "memory between conversations" (the default a new conversation starts with).
 * Fails closed: when it cannot be read there is no claim that the person turned it on, so shared memory is not touched.
 */
export async function fetchCrossMemoryEnabled(
  supabase: SupabaseClient,
  userId: string,
): Promise<boolean> {
  try {
    const { data, error } = await supabase
      .from("profiles")
      .select("cross_memory_enabled")
      .eq("id", userId)
      .maybeSingle();

    if (!error && data) return data.cross_memory_enabled !== false;
  } catch {
    // A read that breaks is treated like a read that failed: no claim that shared memory is on.
  }

  console.warn("[profilePrefs] profile cross-memory preference unavailable");
  return false;
}

/**
 * The person's choice for THIS conversation: every conversation has its own value (migration 057 made it required).
 * Fails closed: when the value cannot be read, or the conversation is not found or is not the person's own, shared memory is
 * neither read nor written and the conversation goes on with its own context. The profile value is NOT a fallback: it is only
 * the default a new conversation starts with, and using it here could open memory the person turned off for this conversation.
 */
export async function fetchConversationCrossMemoryEnabled(
  supabase: SupabaseClient,
  userId: string,
  conversationId: string,
): Promise<boolean> {
  try {
    const { data, error } = await supabase
      .from("conversations")
      .select("cross_memory_enabled")
      .eq("id", conversationId)
      .eq("user_id", userId)
      .maybeSingle();

    if (!error && data) return data.cross_memory_enabled !== false;
  } catch {
    // A read that breaks is treated like a read that failed: shared memory stays closed.
  }

  console.warn("[profilePrefs] conversation cross-memory preference unavailable");
  return false;
}
