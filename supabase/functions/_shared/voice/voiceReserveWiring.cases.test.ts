/**
 * The function «voice» and its reserve on Yandex (03.12.2026): what it does when Cloud.ru does not answer, and where the choice of the voice is kept
 * (one voice for each conversation, migration 157).
 * Run: npx tsx --test supabase/functions/_shared/voice/voiceReserveWiring.cases.test.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const index = read("../../voice/index.ts");
const migration = read("../../../migrations/20261203100000_157_conversation_voices.sql");

describe("the reserve in the function", () => {
  it("asks Yandex only after a failure of the host of Cloud.ru, never for a recording or a request that is itself at fault", () => {
    // The judgement itself lives in cloudruTrouble.ts (cloudruTrouble.cases.test.ts).
    assert.match(index, /import \{ hostTrouble \} from "\.\.\/_shared\/voice\/cloudruTrouble\.ts";/);
    assert.match(index, /if \(!key \|\| !hostTrouble\(error\)\) throw error;/, "dictation");
    assert.match(index, /if \(heard \|\| signal\.aborted \|\| !speechKey\(\) \|\| !hostTrouble\(error\)\) throw error;/, "listening: never after a sound of the part, never after a stop");
  });

  it("has no reserve without the key, and leaves Cloud.ru alone for a minute only when there is one", () => {
    assert.match(index, /const cloudruLeftAlone = \(\): boolean => Date\.now\(\) < cloudruLeftUntil && speechKey\(\) !== null;/);
    assert.match(index, /const CLOUDRU_LEFT_ALONE_MS = 60_000;/);
  });

  it("reports the trouble of Cloud.ru, not the one of Yandex, when both fail; and tells the owner when the key or the money is refused", () => {
    assert.equal((index.match(/throw cloudruError \?\? error;/g) ?? []).length, 2, "dictation and listening");
    assert.match(index, /status === 401 \|\| status === 402 \|\| status === 403\) await sendProviderAlertSafely\("voice_refused"\)/);
    assert.match(index, /async reserveUsed\(\) \{\n\s+await sendProviderAlertSafely\("voice_switched"\);/);
  });

  it("speaks in the voice of the conversation on both hosts: the name for Cloud.ru, the reserve for Yandex", () => {
    assert.match(index, /speakPart\(socket, part, voice\.cloudru, onAudio\)/);
    assert.match(index, /speakPartOnYandex\(part, voice\.reserve, \{/);
    assert.doesNotMatch(index, /DEFAULT_VOICE/, "no voice is wired in any more");
  });

  it("keeps the choice of a conversation in its own table through the service key, one row a conversation, only for the person's own conversation", () => {
    assert.match(index, /from\("conversation_voices"\)\.select\("voice"\)\.eq\("conversation_id", conversationId\)\.eq\("user_id", userId\)\.maybeSingle\(\)/);
    assert.match(index, /from\("conversations"\)\.select\("id"\)\.eq\("id", conversationId\)\.eq\("user_id", userId\)\.maybeSingle\(\)/, "the owner is checked: the service key sees every row");
    assert.match(index, /from\("conversation_voices"\)\.upsert\(\{ conversation_id: conversationId, user_id: userId, voice, updated_at/);
    assert.doesNotMatch(index, /voice_preferences/, "the table of a person is gone");
  });
});

describe("migration 157", () => {
  it("is closed to people: row security on, every right taken away, only the service key reads and writes", () => {
    assert.match(migration, /ALTER TABLE public\.conversation_voices ENABLE ROW LEVEL SECURITY;/);
    assert.match(migration, /REVOKE ALL ON public\.conversation_voices FROM PUBLIC, anon, authenticated, service_role;/);
    assert.match(migration, /GRANT SELECT, INSERT, UPDATE ON public\.conversation_voices TO service_role;/);
    assert.doesNotMatch(migration, /GRANT[^;]*\b(anon|authenticated|PUBLIC)\b/);
  });

  it("is one row for a conversation that goes with the conversation and with the account, and holds a plain name (the list lives in the code)", () => {
    assert.match(migration, /conversation_id uuid PRIMARY KEY REFERENCES public\.conversations\(id\) ON DELETE CASCADE/);
    assert.match(migration, /user_id uuid NOT NULL REFERENCES auth\.users\(id\) ON DELETE CASCADE/);
    assert.match(migration, /voice text NOT NULL CHECK \(voice ~ '\^\[a-z_\]\{1,24\}\$'\)/);
  });

  it("replaces the table of a person of migration 156", () => {
    assert.match(migration, /DROP TABLE public\.voice_preferences;/);
  });
});
