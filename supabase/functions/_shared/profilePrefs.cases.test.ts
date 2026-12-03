import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import {
  fetchConversationCrossMemoryEnabled,
  fetchCrossMemoryEnabled,
  fetchLegacyMemoryCompatibilityEnabled,
} from "./profilePrefs.ts";

type RowResult = {
  data: {
    cross_memory_enabled?: boolean | null;
    legacy_memory_compat_enabled?: boolean | null;
  } | null;
  error: { message: string } | null;
};

function preferenceClient(results: {
  conversation: RowResult;
  profile?: RowResult;
}) {
  const calls: Array<{ table: string; filters: Array<[string, string]> }> = [];

  const client = {
    from(table: string) {
      const call = { table, filters: [] as Array<[string, string]> };
      calls.push(call);
      const query = {
        select() {
          return query;
        },
        eq(field: string, value: string) {
          call.filters.push([field, value]);
          return query;
        },
        async maybeSingle() {
          return table === "conversations"
            ? results.conversation
            : results.profile ?? {
              data: { cross_memory_enabled: true },
              error: null,
            };
        },
      };
      return query;
    },
  };

  return { client: client as unknown as SupabaseClient, calls };
}

async function collectWarnings<T>(run: () => Promise<T>): Promise<{ result: T; warnings: string[] }> {
  const warnings: string[] = [];
  const originalWarn = console.warn;
  console.warn = (...args: unknown[]) => warnings.push(args.map(String).join(" "));
  try {
    return { result: await run(), warnings };
  } finally {
    console.warn = originalWarn;
  }
}

describe("fetchConversationCrossMemoryEnabled", () => {
  it("returns the owned conversation value without consulting the profile default", async () => {
    const { client, calls } = preferenceClient({
      conversation: { data: { cross_memory_enabled: true }, error: null },
      profile: { data: { cross_memory_enabled: false }, error: null },
    });

    assert.equal(
      await fetchConversationCrossMemoryEnabled(client, "user-1", "conversation-1"),
      true,
    );
    assert.deepEqual(calls, [{
      table: "conversations",
      filters: [["id", "conversation-1"], ["user_id", "user-1"]],
    }]);
  });

  it("returns false for a disabled owned conversation", async () => {
    const { client } = preferenceClient({
      conversation: { data: { cross_memory_enabled: false }, error: null },
    });

    assert.equal(
      await fetchConversationCrossMemoryEnabled(client, "user-1", "conversation-1"),
      false,
    );
  });

  // The person's choice for THIS conversation is never replaced by a guess. When it cannot be read, the conversation goes on
  // with its own context and the memory shared between conversations is neither read nor written.
  it("does not use shared memory when the conversation setting cannot be read, even if the profile has it on", async () => {
    const { client, calls } = preferenceClient({
      conversation: { data: null, error: { message: "SUPER_SECRET_DATABASE_MESSAGE" } },
      profile: { data: { cross_memory_enabled: true }, error: null },
    });

    const { result, warnings } = await collectWarnings(() =>
      fetchConversationCrossMemoryEnabled(client, "user-1", "conversation-1")
    );

    assert.equal(result, false);
    assert.deepEqual(calls.map((call) => call.table), ["conversations"], "the profile is not asked at all");
    assert.equal(warnings.length, 1);
    assert.equal(warnings[0].includes("SUPER_SECRET_DATABASE_MESSAGE"), false);
  });

  it("does not use shared memory when neither the conversation nor the profile can be read", async () => {
    const { client } = preferenceClient({
      conversation: { data: null, error: { message: "CONVERSATION_READ_FAILED" } },
      profile: { data: null, error: { message: "PROFILE_READ_FAILED" } },
    });

    const { result, warnings } = await collectWarnings(() =>
      fetchConversationCrossMemoryEnabled(client, "user-1", "conversation-1")
    );

    assert.equal(result, false);
    assert.equal(warnings.some((warning) => /CONVERSATION_READ_FAILED|PROFILE_READ_FAILED/.test(warning)), false);
  });

  it("does not use shared memory for a conversation that is not found or is not the person's own", async () => {
    const { client, calls } = preferenceClient({
      conversation: { data: null, error: null },
      profile: { data: { cross_memory_enabled: true }, error: null },
    });

    const { result } = await collectWarnings(() =>
      fetchConversationCrossMemoryEnabled(client, "user-1", "conversation-of-someone-else")
    );

    assert.equal(result, false);
    assert.deepEqual(calls.map((call) => call.table), ["conversations"]);
  });
});

describe("a read that breaks instead of answering", () => {
  const breakingClient = {
    from() {
      const query = {
        select() {
          return query;
        },
        eq() {
          return query;
        },
        async maybeSingle() {
          throw new Error("SOCKET_RESET_PRIVATE");
        },
      };
      return query;
    },
  } as unknown as SupabaseClient;

  it("does not let the conversation setting break the answer, and does not open shared memory", async () => {
    const { result, warnings } = await collectWarnings(() =>
      fetchConversationCrossMemoryEnabled(breakingClient, "user-1", "conversation-1")
    );

    assert.equal(result, false);
    assert.equal(warnings.some((warning) => warning.includes("SOCKET_RESET_PRIVATE")), false);
  });

  it("does not let the profile setting break the answer, and does not open shared memory", async () => {
    const { result } = await collectWarnings(() => fetchCrossMemoryEnabled(breakingClient, "user-1"));

    assert.equal(result, false);
  });
});

describe("fetchCrossMemoryEnabled (the profile value)", () => {
  it("returns the person's choice when it can be read", async () => {
    const on = preferenceClient({
      conversation: { data: null, error: null },
      profile: { data: { cross_memory_enabled: true }, error: null },
    });
    const off = preferenceClient({
      conversation: { data: null, error: null },
      profile: { data: { cross_memory_enabled: false }, error: null },
    });

    assert.equal(await fetchCrossMemoryEnabled(on.client, "user-1"), true);
    assert.equal(await fetchCrossMemoryEnabled(off.client, "user-1"), false);
  });

  it("does not claim that shared memory is on when the profile cannot be read", async () => {
    const { client } = preferenceClient({
      conversation: { data: null, error: null },
      profile: { data: null, error: { message: "PRIVATE_DATABASE_ERROR" } },
    });

    const { result, warnings } = await collectWarnings(() => fetchCrossMemoryEnabled(client, "user-1"));

    assert.equal(result, false);
    assert.equal(warnings.some((warning) => warning.includes("PRIVATE_DATABASE_ERROR")), false);
  });

  it("does not claim that shared memory is on when there is no profile row", async () => {
    const { client } = preferenceClient({
      conversation: { data: null, error: null },
      profile: { data: null, error: null },
    });

    assert.equal(await fetchCrossMemoryEnabled(client, "user-1"), false);
  });
});

describe("fetchLegacyMemoryCompatibilityEnabled", () => {
  it("returns true only for an explicit profile opt-in", async () => {
    const { client } = preferenceClient({
      conversation: { data: null, error: null },
      profile: {
        data: { cross_memory_enabled: true, legacy_memory_compat_enabled: true },
        error: null,
      },
    });

    assert.equal(await fetchLegacyMemoryCompatibilityEnabled(client, "user-1"), true);
  });

  it("fails closed when the flag is missing or unreadable", async () => {
    const missing = preferenceClient({
      conversation: { data: null, error: null },
      profile: { data: { cross_memory_enabled: true }, error: null },
    });
    assert.equal(
      await fetchLegacyMemoryCompatibilityEnabled(missing.client, "user-1"),
      false,
    );

    const unavailable = preferenceClient({
      conversation: { data: null, error: null },
      profile: { data: null, error: { message: "PRIVATE_DATABASE_ERROR" } },
    });
    const warnings: string[] = [];
    const originalWarn = console.warn;
    console.warn = (...args: unknown[]) => warnings.push(args.map(String).join(" "));
    try {
      assert.equal(
        await fetchLegacyMemoryCompatibilityEnabled(unavailable.client, "user-1"),
        false,
      );
    } finally {
      console.warn = originalWarn;
    }
    assert.equal(warnings.some((warning) => warning.includes("PRIVATE_DATABASE_ERROR")), false);
  });
});
