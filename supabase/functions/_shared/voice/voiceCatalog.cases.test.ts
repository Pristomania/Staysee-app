/**
 * The voices of Stacy (03.12.2026): the list, the reserve of every voice, and the mirror of the labels in the app.
 * Run: npx tsx --test supabase/functions/_shared/voice/voiceCatalog.cases.test.ts
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { DEFAULT_VOICE_ID, VOICE_OPTIONS, isVoiceId, voiceOption } from "./voiceCatalog.ts";
import { VOICE_CHOICES } from "../../../../src/lib/voiceCatalog.ts";

describe("the list of voices", () => {
  it("has the main voice first, three female voices and two male, with the names of Cloud.ru that exist", () => {
    assert.equal(VOICE_OPTIONS[0].id, DEFAULT_VOICE_ID);
    assert.equal(VOICE_OPTIONS[0].cloudru, "Bab-Energetic", "the voice chosen on 28.11.2026 stays the main one");
    assert.deepEqual(VOICE_OPTIONS.map((o) => o.sex), ["f", "f", "f", "m", "m"]);
    const known = ["Mer-Operator", "Kaz-Lifelike", "Tsb-Freespeech", "Tsb-Hesitating", "Gli-Operator", "Gli-Freespeech", "Bab-Debate", "Bab-Energetic", "Bab-Freespeech"];
    for (const option of VOICE_OPTIONS) assert.ok(known.includes(option.cloudru), option.cloudru);
    assert.equal(new Set(VOICE_OPTIONS.map((o) => o.id)).size, VOICE_OPTIONS.length);
    assert.equal(new Set(VOICE_OPTIONS.map((o) => o.cloudru)).size, VOICE_OPTIONS.length);
  });

  it("shows people a short description and no name of a voice or of a person", () => {
    for (const option of VOICE_OPTIONS) {
      assert.ok(option.label.length > 0 && option.label.length <= 24, option.label);
      assert.ok(option.description.length > 0 && option.description.length <= 70, option.description);
      assert.doesNotMatch(`${option.label} ${option.description}`, /[A-Za-z]/, "no latin name of a voice in what people read");
    }
  });

  it("knows an id, and gives the main voice for anything else", () => {
    assert.equal(isVoiceId("warm"), true);
    for (const bad of [undefined, null, "", "Bab-Energetic", "nobody", 7]) assert.equal(isVoiceId(bad), false, String(bad));
    assert.equal(voiceOption("lively_male").cloudru, "Mer-Operator");
    for (const bad of [undefined, null, "", "nobody"]) assert.equal(voiceOption(bad as string | null | undefined).id, DEFAULT_VOICE_ID);
  });
});

describe("the reserve of every voice on Yandex", () => {
  it("is one female voice of the new family for all the female voices, and one male voice for the male ones (the owner's choice)", () => {
    for (const o of VOICE_OPTIONS.filter((v) => v.sex === "f")) assert.deepEqual(o.reserve, { model: "livetts", voice: "vera", role: "support", speed: 0.9 });
    for (const o of VOICE_OPTIONS.filter((v) => v.sex === "m")) assert.deepEqual({ ...o.reserve, speed: 0 }, { model: "general", voice: "alexander", role: "good", speed: 0 });
  });

  it("has a speed inside what its family accepts, and the male pace follows the voice of Cloud.ru", () => {
    for (const o of VOICE_OPTIONS) {
      if (o.reserve.model === "livetts") assert.ok(o.reserve.speed >= 0.9 && o.reserve.speed <= 1.2, `${o.id} ${o.reserve.speed}`);
      else assert.ok(o.reserve.speed >= 0.8 && o.reserve.speed <= 1.3, `${o.id} ${o.reserve.speed}`);
    }
    assert.equal(voiceOption("calm_male").reserve.speed, 1.1);
    assert.equal(voiceOption("lively_male").reserve.speed, 1.15);
  });
});

describe("the mirror in the app", () => {
  it("has the same ids, labels, descriptions and sexes, in the same order", () => {
    assert.deepEqual(
      VOICE_CHOICES.map(({ id, label, description, sex }) => ({ id, label, description, sex })),
      VOICE_OPTIONS.map(({ id, label, description, sex }) => ({ id, label, description, sex })),
    );
  });
});
