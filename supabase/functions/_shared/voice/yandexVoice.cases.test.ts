/**
 * The reserve of the voice on Yandex SpeechKit (03.12.2026): the request of a part, the sound that comes back, the dictation cut into pieces.
 * Run: npx tsx --test supabase/functions/_shared/voice/yandexVoice.cases.test.ts
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { yandexDictationCostUsd, yandexSpeechCostUsd } from "./pricing.ts";
import { VOICE_OPTIONS } from "./voiceCatalog.ts";
import { STT_CHUNK_SECONDS, YANDEX_STT_URL, YANDEX_TTS_URL, YandexVoiceError, speakPartOnYandex, speechRequestBody, splitRecording, transcribeOnYandex } from "./yandexVoice.ts";

const KEY = "AQVN-fake-voice-key-0123456789abcdef";
const FEMALE = VOICE_OPTIONS[0].reserve;
const MALE = VOICE_OPTIONS[3].reserve;
const b64 = (bytes: number[]) => btoa(String.fromCharCode(...bytes));
const lines = (...chunks: number[][]) => chunks.map((c) => JSON.stringify({ result: { audioChunk: { data: b64(c) } } })).join("\n");

function recorder(respond: (url: string, init: RequestInit) => Response | Promise<Response>) {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    return await respond(String(url), init ?? {});
  }) as typeof fetch;
  return { calls, fetchImpl };
}

describe("the request to speak a part", () => {
  it("names the new family with its own model, and the old one with none; the voice, the role and the speed are hints", () => {
    assert.deepEqual(speechRequestBody("Привет.", FEMALE), {
      model: "livetts", text: "Привет.", outputAudioSpec: { rawAudio: { sampleRateHertz: 24000 } }, loudnessNormalizationType: "LUFS",
      hints: [{ voice: "vera" }, { role: "support" }, { speed: 0.9 }],
    });
    const male = speechRequestBody("Привет.", MALE);
    assert.ok(!("model" in male));
    assert.deepEqual(male.hints, [{ voice: "alexander" }, { role: "good" }, { speed: 1.1 }]);
  });

  it("asks the host of SpeechKit with its own key and the header that keeps nothing, and gives the sound on in order", async () => {
    const { calls, fetchImpl } = recorder(() => new Response(lines([1, 2], [3, 4, 5]), { status: 200 }));
    const heard: number[][] = [];
    await speakPartOnYandex("Привет.", FEMALE, { apiKey: KEY, onAudio: (a) => heard.push([...a]), fetchImpl });
    assert.equal(calls[0].url, YANDEX_TTS_URL);
    const sent = calls[0].init.headers as Record<string, string>;
    assert.equal(sent.Authorization, `Api-Key ${KEY}`);
    assert.equal(sent["x-data-logging-enabled"], "false");
    assert.deepEqual(heard, [[1, 2], [3, 4, 5]]);
  });

  it("fails with the status when Yandex refuses, and when no sound comes; never with the words of the answer", async () => {
    for (const status of [401, 403, 429, 500]) {
      const { fetchImpl } = recorder(() => new Response(JSON.stringify({ error: { message: "the words of Yandex" } }), { status }));
      await assert.rejects(() => speakPartOnYandex("Привет.", FEMALE, { apiKey: KEY, onAudio: () => {}, fetchImpl }), (e: unknown) => e instanceof YandexVoiceError && e.status === status && !/words/.test(e.message));
    }
    const { fetchImpl } = recorder(() => new Response("{}\n\n", { status: 200 }));
    await assert.rejects(() => speakPartOnYandex("Привет.", FEMALE, { apiKey: KEY, onAudio: () => {}, fetchImpl }), YandexVoiceError);
  });
});

describe("the dictation on Yandex", () => {
  const recording = (seconds: number) => {
    const bytes = new Uint8Array(44 + seconds * 32_000);
    bytes.fill(7, 44);
    return bytes;
  };

  it("cuts the recording into pieces of 25 seconds at most, never inside a sample", () => {
    const pieces = splitRecording(new Uint8Array(60 * 32_000));
    assert.deepEqual(pieces.map((p) => p.length / 32_000), [25, 25, 10]);
    assert.ok(pieces.every((p) => p.length % 2 === 0));
    assert.equal(STT_CHUNK_SECONDS, 25);
  });

  it("sends the sound without the header, piece by piece, and joins the text", async () => {
    let n = 0;
    const { calls, fetchImpl } = recorder(() => new Response(JSON.stringify({ result: ["Первая часть.", "", "Вторая."][n++] }), { status: 200 }));
    const text = await transcribeOnYandex(recording(60), { apiKey: KEY, fetchImpl });
    assert.equal(text, "Первая часть. Вторая.");
    assert.equal(calls.length, 3);
    assert.ok(calls[0].url.startsWith(`${YANDEX_STT_URL}?lang=ru-RU&format=lpcm&sampleRateHertz=16000`));
    assert.equal((calls[0].init.body as Uint8Array).length, 25 * 32_000, "the 44 bytes of the header are not sent");
    const sent = calls[0].init.headers as Record<string, string>;
    assert.equal(sent.Authorization, `Api-Key ${KEY}`);
    assert.equal(sent["x-data-logging-enabled"], "false");
  });

  it("fails with the status when a piece is refused, and when the answer cannot be read", async () => {
    const refused = recorder(() => new Response("{}", { status: 503 }));
    await assert.rejects(() => transcribeOnYandex(recording(5), { apiKey: KEY, fetchImpl: refused.fetchImpl }), (e: unknown) => e instanceof YandexVoiceError && e.status === 503);
    const odd = recorder(() => new Response(JSON.stringify({ nothing: true }), { status: 200 }));
    await assert.rejects(() => transcribeOnYandex(recording(5), { apiKey: KEY, fetchImpl: odd.fetchImpl }), YandexVoiceError);
  });
});

describe("what the reserve costs", () => {
  const rub = (usd: number) => usd * 90;
  it("counts a request of Yandex for every part spoken", () => {
    assert.ok(Math.abs(rub(yandexSpeechCostUsd(1)) - 0.1626) < 1e-9);
    assert.ok(Math.abs(rub(yandexSpeechCostUsd(10)) - 1.626) < 1e-9);
  });

  it("counts a dictation by the pieces of 25 seconds, each by the started 15 seconds, and never at zero", () => {
    assert.ok(Math.abs(rub(yandexDictationCostUsd(10)) - 0.1626) < 1e-9, "one unit");
    assert.ok(Math.abs(rub(yandexDictationCostUsd(25)) - 0.3252) < 1e-9, "25 s = two units");
    assert.ok(Math.abs(rub(yandexDictationCostUsd(60)) - 0.1626 * (2 + 2 + 1)) < 1e-9, "25 + 25 + 10 s");
    assert.ok(yandexDictationCostUsd(0.4) > 0);
    assert.equal(yandexDictationCostUsd(0), 0);
  });
});
