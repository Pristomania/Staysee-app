/**
 * The function «voice» and its reserve on Yandex (03.12.2026): what it does when Cloud.ru does not answer, and where the choice of the voice is kept.
 * Run: npx tsx --test supabase/functions/_shared/voice/voiceReserveWiring.cases.test.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const index = read("../../voice/index.ts");
const migration = read("../../../migrations/20261203080000_156_voice_preferences.sql");

describe("the reserve in the function", () => {
  it("asks Yandex only after a failure of the host of Cloud.ru, never for a recording or a request that is itself at fault", () => {
    assert.match(index, /function hostTrouble\(error: unknown\): boolean \{\n\s+if \(error instanceof CloudruVoiceError\) return isHostFailure\(/);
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

  it("speaks in the voice of the person on both hosts: the name for Cloud.ru, the reserve for Yandex", () => {
    assert.match(index, /speakPart\(socket, part, voice\.cloudru, onAudio\)/);
    assert.match(index, /speakPartOnYandex\(part, voice\.reserve, \{/);
    assert.doesNotMatch(index, /DEFAULT_VOICE/, "no voice is wired in any more");
  });

  it("keeps the choice in its own table through the service key, one row a person", () => {
    assert.match(index, /from\("voice_preferences"\)\.select\("voice"\)\.eq\("user_id", userId\)\.maybeSingle\(\)/);
    assert.match(index, /from\("voice_preferences"\)\.upsert\(\{ user_id: userId, voice, updated_at/);
  });
});

describe("migration 156", () => {
  it("is closed to people: row security on, every right taken away, only the service key reads and writes", () => {
    assert.match(migration, /ALTER TABLE public\.voice_preferences ENABLE ROW LEVEL SECURITY;/);
    assert.match(migration, /REVOKE ALL ON public\.voice_preferences FROM PUBLIC, anon, authenticated, service_role;/);
    assert.match(migration, /GRANT SELECT, INSERT, UPDATE ON public\.voice_preferences TO service_role;/);
    assert.doesNotMatch(migration, /GRANT[^;]*\b(anon|authenticated|PUBLIC)\b/);
  });

  it("is one row for a person that goes with the account, and holds a plain name (the list lives in the code)", () => {
    assert.match(migration, /user_id uuid PRIMARY KEY REFERENCES auth\.users\(id\) ON DELETE CASCADE/);
    assert.match(migration, /voice text NOT NULL CHECK \(voice ~ '\^\[a-z_\]\{1,24\}\$'\)/);
  });
});
