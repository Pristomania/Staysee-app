/** The rules of the function «voice»: who may dictate and listen, for how long, and what is written down. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { CloudruVoiceError } from "./cloudruVoice.ts";
import { handleVoice, type VoiceAllowance, type VoiceCost, type VoiceDeps, voiceSwitchedOn } from "./service.ts";

function wav(seconds: number): Uint8Array {
  const data = Math.round(seconds * 16000) * 2;
  const bytes = new Uint8Array(44 + data);
  const view = new DataView(bytes.buffer);
  const word = (at: number, text: string) => [...text].forEach((c, i) => bytes[at + i] = c.charCodeAt(0));
  word(0, "RIFF"); view.setUint32(4, 36 + data, true); word(8, "WAVE"); word(12, "fmt ");
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, 16000, true); view.setUint32(28, 32000, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  word(36, "data"); view.setUint32(40, data, true);
  return bytes;
}

const MESSAGE = "11111111-1111-4111-8111-111111111111";
const CONVERSATION = "22222222-2222-4222-8222-222222222222";
const OTHER_CONVERSATION = "33333333-3333-4333-8333-333333333333";
const PREMIUM: VoiceAllowance = { tier: "premium", unlimited: true, allowed: true, reason: null, limit_seconds: null, used_seconds: 10 };
const BASIC: VoiceAllowance = { tier: "basic", unlimited: false, allowed: true, reason: null, limit_seconds: 3600, used_seconds: 3590 };
const FREE: VoiceAllowance = { tier: "free", unlimited: false, allowed: false, reason: "no_voice_in_plan", limit_seconds: 0, used_seconds: 0 };

function setup(options: Partial<VoiceDeps> & { allowanceIs?: VoiceAllowance | null } = {}) {
  const costs: VoiceCost[] = [];
  const alerts: number[] = [];
  const spoken: string[] = [];
  const transcribed: number[] = [];
  const voices: string[] = [];
  /** conversation → the voice kept for it */
  const chosen = new Map<string, string>();
  const reserve: string[] = [];
  const waiting: Promise<unknown>[] = [];
  const { allowanceIs, ...overrides } = options;
  const deps: VoiceDeps = {
    authenticate: async (header) => header === "Bearer good" ? { userId: "user-1", token: "good" } : null,
    switchedOn: () => true,
    allowance: async () => allowanceIs === undefined ? PREMIUM : allowanceIs,
    claim: async () => ({ state: "taken", release: async () => {} }),
    stopped: async () => false,
    loadReply: async () => ({ content: "**Первое** предложение. 🌿 Второе.", conversationId: CONVERSATION }),
    transcribe: async (recording) => { transcribed.push(recording.length); return { text: "Привет.", host: "cloudru" }; },
    speak: async (part, voice, onAudio) => { spoken.push(part); voices.push(voice.id); onAudio(new Uint8Array(48000), "cloudru"); },
    voiceChoice: async (_user, conversation) => chosen.get(conversation) ?? null,
    saveVoiceChoice: async (_user, conversation, voice) => { chosen.set(conversation, voice); return "saved"; },
    reserveUsed: async (kind) => { reserve.push(kind); },
    writeCost: async (cost) => { costs.push(cost); },
    refused: async (status) => { alerts.push(status); },
    keepAlive: (work) => { waiting.push(work); },
    ...overrides,
  };
  return { deps, costs, alerts, spoken, transcribed, voices, chosen, reserve, settled: () => Promise.all(waiting) };
}

function call(action: string, body?: BodyInit, token = "good", headers: Record<string, string> = {}): Request {
  return new Request(`http://local/voice?action=${action}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, ...(typeof body === "string" ? { "Content-Type": "application/json" } : { "Content-Type": "audio/wav" }), ...headers },
    body,
  });
}
const speak = (messageId = MESSAGE) => call("speak", JSON.stringify({ messageId }));

describe("who gets the voice", () => {
  it("answers nobody without signing in, and no other method or action", async () => {
    const { deps } = setup();
    assert.equal((await handleVoice(call("status", undefined, "bad"), deps)).status, 401);
    assert.equal((await handleVoice(new Request("http://local/voice?action=status"), deps)).status, 405);
    assert.equal((await handleVoice(call("sing"), deps)).status, 400);
    const preflight = await handleVoice(new Request("http://local/voice", { method: "OPTIONS" }), deps);
    assert.equal(preflight.status, 200);
    assert.match(preflight.headers.get("Access-Control-Allow-Headers") ?? "", /X-Conversation-Id/);
  });

  it("says «unavailable» (503), not «sign in again» (401), when the sign-in service is busy (02.12.2026)", async () => {
    const { deps } = setup({ authenticate: async () => "unavailable" });
    const res = await handleVoice(call("status"), deps);
    assert.equal(res.status, 503);
    assert.deepEqual(await res.json(), { error: "unavailable" });
  });

  it("tells a premium person that both work, five minutes at a time", async () => {
    const { deps } = setup();
    assert.deepEqual(await (await handleVoice(call("status"), deps)).json(), {
      dictation: { available: true, reason: null, remainingSeconds: null, maxRecordingSeconds: 300 },
      speech: { available: true, reason: null },
      voice: { canChoose: true, current: "confident", chosen: false },
      minutes: { unlimited: true, limitSeconds: null, planSecondsLeft: null, packSecondsLeft: 0 },
    });
  });

  it("tells in the status that the money of the voice is spent while minutes are left, so that the app can say so", async () => {
    const { deps } = setup({ allowanceIs: { ...PREMIUM, unlimited: false, allowed: false, reason: "voice_cost_cap", limit_seconds: 14400, used_seconds: 600 } });
    const status = await (await handleVoice(call("status"), deps)).json();
    assert.deepEqual(status.dictation, { available: false, reason: "voice_cost_cap", remainingSeconds: 13800, maxRecordingSeconds: 300 });
    assert.deepEqual(status.speech, { available: false, reason: "voice_cost_cap" });
    assert.equal(status.minutes.planSecondsLeft, 13800, "the minutes are left: only the money is not");
  });

  it("gives the basic plan the dictation with what is left, and no listening", async () => {
    const { deps } = setup({ allowanceIs: BASIC });
    assert.deepEqual(await (await handleVoice(call("status"), deps)).json(), {
      dictation: { available: true, reason: null, remainingSeconds: 10, maxRecordingSeconds: 10 },
      speech: { available: false, reason: "not_in_plan" },
      voice: { canChoose: false, current: "confident", chosen: false },
      minutes: { unlimited: false, limitSeconds: 3600, planSecondsLeft: 10, packSecondsLeft: 0 },
    });
  });

  it("adds the bought minutes to what is left, and lets a recording go on into them", async () => {
    const withPack = { ...BASIC, used_seconds: 3600, pack_seconds_left: 3600 };
    const { deps } = setup({ allowanceIs: withPack });
    const status = await (await handleVoice(call("status"), deps)).json();
    assert.equal(status.dictation.remainingSeconds, 3600);
    assert.deepEqual(status.minutes, { unlimited: false, limitSeconds: 3600, planSecondsLeft: 0, packSecondsLeft: 3600 });
    const dictated = await handleVoice(call("transcribe", wav(20)), setup({ allowanceIs: { ...BASIC, pack_seconds_left: 60 } }).deps);
    assert.deepEqual(await dictated.json(), { text: "Привет.", remainingSeconds: 50 });
  });

  it("gives the free plan nothing", async () => {
    const { deps } = setup({ allowanceIs: FREE });
    const status = await (await handleVoice(call("status"), deps)).json();
    assert.equal(status.dictation.available, false);
    assert.equal(status.dictation.reason, "no_voice_in_plan");
    assert.equal(status.speech.available, false);
    assert.equal(status.minutes, null, "a plan without voice has no counter");
  });

  it("is open only to the accounts it is switched on for", async () => {
    const { deps, transcribed, spoken } = setup({ switchedOn: () => false });
    assert.deepEqual(await (await handleVoice(call("status"), deps)).json(), {
      dictation: { available: false, reason: "not_enabled", remainingSeconds: null, maxRecordingSeconds: 300 },
      speech: { available: false, reason: "not_enabled" },
      minutes: null,
    });
    for (const request of [call("transcribe", wav(1)), speak()]) {
      const response = await handleVoice(request, deps);
      assert.equal(response.status, 403);
      assert.equal((await response.json()).error, "not_enabled");
    }
    assert.equal(transcribed.length + spoken.length, 0);
  });

  it("reads the list of those accounts: nobody unless named, or everybody", () => {
    const id = "0f0f0f0f-1111-4222-8333-444444444444";
    assert.equal(voiceSwitchedOn(undefined, id), false);
    assert.equal(voiceSwitchedOn("", id), false);
    assert.equal(voiceSwitchedOn(`aaaa, ${id} ,bbbb`, id), true);
    assert.equal(voiceSwitchedOn(id.slice(0, 8), id), false, "a part of a number is not the number");
    assert.equal(voiceSwitchedOn("all", id), true);
  });

  it("closes the voice when the allowance cannot be read", async () => {
    const { deps, transcribed } = setup({ allowanceIs: null });
    assert.equal((await handleVoice(call("transcribe", wav(1)), deps)).status, 503);
    assert.equal(transcribed.length, 0);
  });
});

describe("dictation", () => {
  it("returns the words and writes the seconds and the price down", async () => {
    const { deps, costs, settled } = setup({ allowanceIs: { ...BASIC, used_seconds: 0 } });
    const response = await handleVoice(call("transcribe", wav(4.5), "good", { "X-Conversation-Id": CONVERSATION }), deps);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { text: "Привет.", remainingSeconds: 3595 });
    await settled();
    assert.equal(costs.length, 1);
    assert.deepEqual(
      { ...costs[0], latencyMs: 0 },
      { userId: "user-1", conversationId: CONVERSATION, callKind: "voice_dictation", model: "GigaChat/GigaASR", costUsd: 0.05 / 90, audioSeconds: 4.5, latencyMs: 0 },
    );
  });

  it("does not ask Cloud.ru when the plan or the minutes do not allow", async () => {
    for (const allowanceIs of [FREE, { ...BASIC, allowed: false, reason: "minutes_used" }, { ...BASIC, allowed: false, reason: "voice_cost_cap" }]) {
      const { deps, transcribed, costs } = setup({ allowanceIs });
      const response = await handleVoice(call("transcribe", wav(1)), deps);
      assert.equal(response.status, 403);
      assert.equal((await response.json()).error, allowanceIs.reason);
      assert.equal(transcribed.length + costs.length, 0);
    }
  });

  it("refuses what is not the recording, and a recording longer than what is allowed", async () => {
    const premium = setup();
    assert.equal((await handleVoice(call("transcribe", new Uint8Array(500)), premium.deps)).status, 400);
    assert.equal((await handleVoice(call("transcribe", wav(304)), premium.deps)).status, 413);
    assert.equal((await handleVoice(call("transcribe", new Uint8Array(11_000_000)), premium.deps)).status, 413);
    assert.equal((await handleVoice(call("transcribe", wav(302)), premium.deps)).status, 200, "a moment over is the lag of the Stop button");
    const basic = setup({ allowanceIs: BASIC });
    assert.equal((await handleVoice(call("transcribe", wav(20)), basic.deps)).status, 413, "10 seconds were left");
  });

  it("tells the owner when Cloud.ru refuses, and writes no price", async () => {
    const { deps, costs, alerts, settled } = setup({ transcribe: async () => { throw new CloudruVoiceError("no", 403); } });
    const response = await handleVoice(call("transcribe", wav(1)), deps);
    assert.equal(response.status, 502);
    await settled();
    assert.deepEqual(alerts, [403]);
    assert.equal(costs.length, 0);
  });

  it("does not call a time-out a refusal", async () => {
    const { deps, alerts } = setup({ transcribe: async () => { throw new Error("timeout"); } });
    assert.equal((await handleVoice(call("transcribe", wav(1)), deps)).status, 502);
    assert.deepEqual(alerts, []);
  });

  it("ignores a conversation number that is not one", async () => {
    const { deps, costs, settled } = setup();
    await handleVoice(call("transcribe", wav(1), "good", { "X-Conversation-Id": "x'; drop" }), deps);
    await settled();
    assert.equal(costs[0].conversationId, null);
  });
});

describe("listening", () => {
  it("reads the saved answer, cleaned, as a stream of sound, and writes it down", async () => {
    const { deps, spoken, costs, settled } = setup();
    const response = await handleVoice(speak(), deps);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("Content-Type"), "audio/pcm");
    assert.equal(response.headers.get("X-Accel-Buffering"), "no");
    assert.equal((await response.arrayBuffer()).byteLength, 96000);
    await settled();
    assert.deepEqual(spoken, ["Первое предложение.", "Второе."]);
    assert.deepEqual(
      { ...costs[0], latencyMs: 0 },
      { userId: "user-1", conversationId: CONVERSATION, callKind: "voice_speech", model: "GigaChat/SaluteSpeech", costUsd: ((26 / 1000) * 0.4148) / 90, audioSeconds: 2, latencyMs: 0 },
    );
  });

  it("tries smaller pieces when Cloud.ru fails on a part, in order, and pays only for what sounded", async () => {
    const sentence = "Первая часть этой длинной фразы, вторая часть этой длинной фразы.";
    const heard: string[] = [];
    const { deps, costs, settled } = setup({
      loadReply: async () => ({ content: `${sentence} Конец.`, conversationId: CONVERSATION }),
      speak: async (part, _voice, onAudio) => {
        if (part === sentence) throw new CloudruVoiceError("speech refused");
        heard.push(part);
        onAudio(new Uint8Array(48000), "cloudru");
      },
    });
    const response = await handleVoice(speak(), deps);
    assert.equal((await response.arrayBuffer()).byteLength, 144000);
    await settled();
    assert.deepEqual(heard, ["Первая часть этой длинной фразы,", "вторая часть этой длинной фразы.", "Конец."]);
    assert.ok(Math.abs(costs[0].costUsd - ((heard.join("").length / 1000) * 0.4148) / 90) < 1e-12);
  });

  it("does not try again when Cloud.ru refuses the key or the money", async () => {
    let asked = 0;
    const { deps } = setup({
      loadReply: async () => ({ content: "Первая часть этой длинной фразы, вторая часть этой длинной фразы.", conversationId: CONVERSATION }),
      speak: async () => { asked += 1; throw new CloudruVoiceError("upgrade refused", 402); },
    });
    assert.equal((await handleVoice(speak(), deps)).status, 502);
    assert.equal(asked, 1);
  });

  it("takes only the number of a message from the browser, never a text", async () => {
    const { deps, spoken } = setup();
    for (const body of ["{}", JSON.stringify({ messageId: "greeting" }), JSON.stringify({ text: "прочти это" }), "not json"]) {
      assert.equal((await handleVoice(call("speak", body), deps)).status, 400, body);
    }
    assert.equal(spoken.length, 0);
  });

  it("is for the premium plan, for answers the person may read, and within the minutes", async () => {
    const cases: Array<[Partial<VoiceDeps> & { allowanceIs?: VoiceAllowance }, number, string]> = [
      [{ allowanceIs: BASIC }, 403, "not_in_plan"],
      [{ allowanceIs: { ...PREMIUM, unlimited: false, allowed: false, reason: "minutes_used", limit_seconds: 7200 } }, 403, "minutes_used"],
      // The money of the voice (migration 158) ran out before the minutes: the person is told to write to support, nothing is spoken or paid.
      [{ allowanceIs: { ...PREMIUM, unlimited: false, allowed: false, reason: "voice_cost_cap", limit_seconds: 14400 } }, 403, "voice_cost_cap"],
      [{ loadReply: async () => "not_found" }, 404, "not_found"],
      [{ loadReply: async () => "locked" }, 403, "conversation_locked"],
      [{ loadReply: async () => null }, 503, "unavailable"],
      [{ loadReply: async () => ({ content: "🌿", conversationId: CONVERSATION }) }, 400, "nothing_to_say"],
    ];
    for (const [options, status, error] of cases) {
      const { deps, spoken, costs } = setup(options);
      const response = await handleVoice(speak(), deps);
      assert.equal(response.status, status, error);
      assert.equal((await response.json()).error, error);
      assert.equal(spoken.length + costs.length, 0);
    }
  });

  it("answers with an error, not with silence, when the first sound never comes", async () => {
    const { deps, alerts, costs, settled } = setup({ speak: async () => { throw new CloudruVoiceError("no", 402); } });
    const response = await handleVoice(speak(), deps);
    assert.equal(response.status, 502);
    await settled();
    assert.deepEqual(alerts, [402]);
    assert.equal(costs.length, 0);
  });

  it("reads a long answer part by part, and pays only for the parts asked for when it breaks off", async () => {
    const long = Array.from({ length: 300 }, (_, i) => `Предложение номер ${i}.`).join(" ");
    let asked = 0;
    const { deps, costs, settled } = setup({
      loadReply: async () => ({ content: long, conversationId: CONVERSATION }),
      speak: async (_part, _voice, onAudio) => {
        asked += 1;
        if (asked > 1) throw new Error("broke");
        onAudio(new Uint8Array(96000), "cloudru");
      },
    });
    const response = await handleVoice(speak(), deps);
    await assert.rejects(response.arrayBuffer(), "the sound ends with an error, so the app does not take it for the whole answer");
    await settled();
    assert.equal(asked, 2);
    assert.equal(costs.length, 1);
    assert.equal(costs[0].audioSeconds, 2);
    assert.ok(costs[0].costUsd > 0 && costs[0].costUsd < ((long.length / 1000) * 0.4148) / 90);
  });

  it("asks for no further part once the person stopped listening, and still writes the cost", async () => {
    const long = Array.from({ length: 300 }, (_, i) => `Предложение номер ${i}.`).join(" ");
    let asked = 0;
    let release: () => void = () => {};
    const { deps, costs, settled } = setup({
      loadReply: async () => ({ content: long, conversationId: CONVERSATION }),
      speak: async (_part, _voice, onAudio) => {
        asked += 1;
        onAudio(new Uint8Array(48000), "cloudru");
        await new Promise<void>((resolve) => { release = resolve; });
      },
    });
    const response = await handleVoice(speak(), deps);
    const reader = response.body!.getReader();
    await reader.read();
    await reader.cancel();
    release();
    await settled();
    assert.equal(asked, 1);
    assert.equal(costs.length, 1);
  });
});

describe("one voice request at a time", () => {
  it("takes a place for dictating and gives it back after the cost is written", async () => {
    const order: string[] = [];
    const { deps } = setup({
      allowanceIs: { ...BASIC, used_seconds: 0 },
      claim: async () => { order.push("taken"); return { state: "taken", release: async () => { order.push("given back"); } }; },
      writeCost: async () => { await new Promise((resolve) => setTimeout(resolve, 5)); order.push("written"); },
    });
    assert.equal((await handleVoice(call("transcribe", wav(2)), deps)).status, 200);
    await new Promise((resolve) => setTimeout(resolve, 30));
    assert.deepEqual(order, ["taken", "written", "given back"]);
  });

  it("gives the place back when the request is refused", async () => {
    let released = 0;
    const { deps, settled } = setup({ allowanceIs: BASIC, claim: async () => ({ state: "taken", release: async () => { released += 1; } }) });
    assert.equal((await handleVoice(call("transcribe", "not a recording"), deps)).status, 400);
    await settled();
    assert.equal(released, 1);
  });

  it("starts nothing paid while the places are taken, or when that cannot be checked", async () => {
    for (const [state, status] of [["busy", 429], ["unavailable", 503]] as const) {
      const { deps, transcribed, spoken } = setup({ allowanceIs: { ...PREMIUM, unlimited: false }, claim: async () => ({ state }) });
      assert.equal((await handleVoice(call("transcribe", wav(2)), deps)).status, status);
      assert.equal((await handleVoice(speak(), deps)).status, status);
      assert.equal(transcribed.length + spoken.length, 0);
    }
  });
});

describe("the limits of the voice that a program would try", () => {
  it("gives dictating and listening their own places, and tells that an account has no limits", async () => {
    const asked: Array<[string, boolean]> = [];
    const { deps } = setup({ claim: async (_userId, kind, unlimited) => { asked.push([kind, unlimited]); return { state: "taken", release: async () => {} }; } });
    await handleVoice(call("transcribe", wav(1)), deps);
    await handleVoice(speak(), deps);
    await handleVoice(call("status"), deps);
    assert.deepEqual(asked, [["dictation", true], ["speech", true]]);
  });

  it("stops an account without limits at its safety ceiling, before anything is paid", async () => {
    for (const [stopped, status] of [[true, 403], [null, 503]] as const) {
      const { deps, transcribed, spoken } = setup({ stopped: async () => stopped });
      assert.equal((await handleVoice(call("transcribe", wav(2)), deps)).status, status);
      assert.equal((await handleVoice(speak(), deps)).status, status);
      assert.equal(transcribed.length + spoken.length, 0);
    }
  });

  it("does not read a saved text far longer than any reply", async () => {
    const { deps, spoken } = setup({ loadReply: async () => ({ content: "Длинное предложение. ".repeat(900), conversationId: CONVERSATION }) });
    const response = await handleVoice(speak(), deps);
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { error: "too_long" });
    assert.equal(spoken.length, 0);
  });
});

describe("a reading that does not fit into the minutes left", () => {
  const premium = (used: number) => ({ ...PREMIUM, unlimited: false, limit_seconds: 7200, used_seconds: used });
  const long = async () => ({ content: "Это предложение про обычный день. ".repeat(60), conversationId: CONVERSATION });

  it("is not started", async () => {
    const { deps, spoken, costs } = setup({ allowanceIs: premium(7190), loadReply: long });
    const response = await handleVoice(speak(), deps);
    assert.equal(response.status, 403);
    assert.deepEqual(await response.json(), { error: "minutes_used" });
    assert.equal(spoken.length + costs.length, 0);
  });

  it("starts when it fits, with a minute to spare, and for an account without a limit", async () => {
    for (const allowanceIs of [premium(7000), premium(7140), PREMIUM]) {
      const { deps, settled } = setup({ allowanceIs, loadReply: async () => ({ content: "Короткий ответ.", conversationId: CONVERSATION }) });
      assert.equal((await handleVoice(speak(), deps)).status, 200);
      await settled();
    }
  });
});

describe("the voice of Stacy, one for each conversation (03.12.2026)", () => {
  const choose = (voice: unknown, token = "good", conversationId: unknown = CONVERSATION) => call("set_voice", JSON.stringify({ voice, conversationId }), token);
  const statusOf = async (deps: VoiceDeps, conversation: string = CONVERSATION) => (await (await handleVoice(call(`status&conversation=${conversation}`), deps)).json()).voice;

  it("lets the premium plan choose among the list for a conversation, keeps it, and says so in the status of that conversation", async () => {
    const { deps, chosen } = setup();
    assert.deepEqual(await statusOf(deps), { canChoose: true, current: "confident", chosen: false }, "nothing is chosen yet: the app asks at the first «Слушать»");
    const response = await handleVoice(choose("warm"), deps);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { voice: "warm", conversationId: CONVERSATION });
    assert.deepEqual([...chosen], [[CONVERSATION, "warm"]]);
    assert.deepEqual(await statusOf(deps), { canChoose: true, current: "warm", chosen: true });
  });

  it("keeps a voice for each conversation apart: the choice of one does not touch another", async () => {
    const { deps } = setup();
    await handleVoice(choose("warm"), deps);
    await handleVoice(choose("lively_male", "good", OTHER_CONVERSATION), deps);
    assert.deepEqual(await statusOf(deps), { canChoose: true, current: "warm", chosen: true });
    assert.deepEqual(await statusOf(deps, OTHER_CONVERSATION), { canChoose: true, current: "lively_male", chosen: true });
    const third = "44444444-4444-4444-8444-444444444444";
    assert.deepEqual(await statusOf(deps, third), { canChoose: true, current: "confident", chosen: false });
    assert.deepEqual((await (await handleVoice(call("status"), deps)).json()).voice, { canChoose: true, current: "confident", chosen: false }, "no conversation asked: nothing is chosen");
    assert.deepEqual((await (await handleVoice(call("status&conversation=not-an-id"), deps)).json()).voice, { canChoose: true, current: "confident", chosen: false });
  });

  it("can change the voice of a conversation again (the three dots)", async () => {
    const { deps } = setup();
    await handleVoice(choose("warm"), deps);
    await handleVoice(choose("young"), deps);
    assert.deepEqual(await statusOf(deps), { canChoose: true, current: "young", chosen: true });
  });

  it("does not let the other plans choose, never shows them a kept voice, and never takes a voice that is not in the list", async () => {
    for (const allowanceIs of [BASIC, FREE]) {
      const { deps, chosen } = setup({ allowanceIs, voiceChoice: async () => "warm" });
      assert.equal((await handleVoice(choose("warm"), deps)).status, 403);
      assert.deepEqual([...chosen], []);
      assert.deepEqual(await statusOf(deps), { canChoose: false, current: "confident", chosen: false }, "a voice kept before going down is not used");
    }
    const { deps, chosen } = setup();
    for (const bad of ["Bab-Energetic", "", "x'; drop", 7, null, undefined]) assert.equal((await handleVoice(choose(bad), deps)).status, 400, String(bad));
    for (const bad of [null, "", "not-an-id", 7, "22222222-2222-4222-8222-22222222222"]) assert.equal((await handleVoice(choose("warm", "good", bad), deps)).status, 400, String(bad));
    assert.equal((await handleVoice(call("set_voice", JSON.stringify({ voice: "warm" })), deps)).status, 400, "no conversation at all");
    assert.equal((await handleVoice(call("set_voice", "not json"), deps)).status, 400);
    assert.deepEqual([...chosen], []);
  });

  it("does not give a voice to a conversation that is not the person's own", async () => {
    const { deps, chosen } = setup({ saveVoiceChoice: async () => "not_found" });
    const response = await handleVoice(choose("warm"), deps);
    assert.equal(response.status, 404);
    assert.deepEqual(await response.json(), { error: "not_found" });
    assert.deepEqual([...chosen], []);
  });

  it("asks nobody who is not signed in or not switched on, and says «unavailable» when the choice cannot be kept", async () => {
    const closed = setup({ switchedOn: () => false });
    assert.equal((await handleVoice(choose("warm"), closed.deps)).status, 403);
    assert.equal((await handleVoice(choose("warm", "bad"), setup().deps)).status, 401);
    const broken = setup({ saveVoiceChoice: async () => "failed" });
    assert.equal((await handleVoice(choose("warm"), broken.deps)).status, 503);
  });

  it("reads the answer in the voice of ITS conversation, and in the main one when nothing is chosen or the choice cannot be read", async () => {
    const chosenVoice = setup();
    await handleVoice(choose("lively_male"), chosenVoice.deps);
    await (await handleVoice(speak(), chosenVoice.deps)).arrayBuffer();
    await chosenVoice.settled();
    assert.deepEqual([...new Set(chosenVoice.voices)], ["lively_male"]);

    const apart = setup({ loadReply: async () => ({ content: "Ответ из другой беседы.", conversationId: OTHER_CONVERSATION }) });
    await handleVoice(choose("lively_male"), apart.deps);
    await (await handleVoice(speak(), apart.deps)).arrayBuffer();
    await apart.settled();
    assert.deepEqual([...new Set(apart.voices)], ["confident"], "the voice chosen in another conversation is not used here");

    const none = setup();
    await (await handleVoice(speak(), none.deps)).arrayBuffer();
    assert.deepEqual([...new Set(none.voices)], ["confident"]);

    const unreadable = setup({ voiceChoice: async () => { throw new Error("db"); } });
    await (await handleVoice(speak(), unreadable.deps)).arrayBuffer();
    assert.deepEqual([...new Set(unreadable.voices)], ["confident"]);
  });

  it("writes the sound that Yandex made at the price of Yandex, a request for every part, and tells the owner", async () => {
    const { deps, costs, reserve, settled } = setup({
      speak: async (_part, _voice, onAudio) => { onAudio(new Uint8Array(48000), "yandex"); },
    });
    await (await handleVoice(speak(), deps)).arrayBuffer();
    await settled();
    assert.equal(costs.length, 1);
    assert.equal(costs[0].model, "yandex/speechkit-tts");
    assert.ok(Math.abs(costs[0].costUsd - (2 * 0.1626) / 90) < 1e-12, "two parts, two requests");
    assert.equal(costs[0].audioSeconds, 2);
    assert.deepEqual(reserve, ["speech"]);
  });

  it("writes two rows when one reading was made by both hosts, each at its own price", async () => {
    let n = 0;
    const { deps, costs, settled } = setup({
      speak: async (_part, _voice, onAudio) => { n += 1; onAudio(new Uint8Array(48000), n === 1 ? "cloudru" : "yandex"); },
    });
    await (await handleVoice(speak(), deps)).arrayBuffer();
    await settled();
    assert.deepEqual(costs.map((c) => c.model).sort(), ["GigaChat/SaluteSpeech", "yandex/speechkit-tts"]);
  });

  it("writes the dictation that Yandex recognised at its price and tells the owner; Cloud.ru's own is not a reserve", async () => {
    const reserved = setup({ transcribe: async () => ({ text: "Привет.", host: "yandex" }) });
    assert.equal((await handleVoice(call("transcribe", wav(30)), reserved.deps)).status, 200);
    await reserved.settled();
    assert.equal(reserved.costs[0].model, "yandex/speechkit-stt");
    assert.equal(reserved.costs[0].audioSeconds, 30);
    assert.deepEqual(reserved.reserve, ["dictation"]);

    const own = setup();
    await handleVoice(call("transcribe", wav(30)), own.deps);
    await own.settled();
    assert.equal(own.costs[0].model, "GigaChat/GigaASR");
    assert.deepEqual(own.reserve, []);
  });
});
