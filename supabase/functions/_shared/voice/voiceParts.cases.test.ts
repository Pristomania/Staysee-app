/** The parts of the voice on Cloud.ru: the recording, the text for speech, the price, the socket and the two requests. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { wavSeconds } from "./wav.ts";
import { halveForSpeech, speechTextOf, splitForSpeech } from "./speechText.ts";
import { dictationCostUsd, speechCostUsd } from "./pricing.ts";
import { type ByteStream, openWebSocket } from "./webSocket.ts";
import { CloudruVoiceError, speakPart, transcribeRussian } from "./cloudruVoice.ts";

function wav(seconds: number, options: { rate?: number; channels?: number; bits?: number; format?: number } = {}): Uint8Array {
  const rate = options.rate ?? 16000, channels = options.channels ?? 1, bits = options.bits ?? 16;
  const data = Math.round(seconds * rate) * channels * (bits / 8);
  const bytes = new Uint8Array(44 + data);
  const view = new DataView(bytes.buffer);
  const word = (at: number, text: string) => [...text].forEach((c, i) => bytes[at + i] = c.charCodeAt(0));
  word(0, "RIFF"); view.setUint32(4, 36 + data, true); word(8, "WAVE"); word(12, "fmt ");
  view.setUint32(16, 16, true); view.setUint16(20, options.format ?? 1, true); view.setUint16(22, channels, true);
  view.setUint32(24, rate, true); view.setUint32(28, rate * channels * (bits / 8), true);
  view.setUint16(32, channels * (bits / 8), true); view.setUint16(34, bits, true);
  word(36, "data"); view.setUint32(40, data, true);
  return bytes;
}

describe("the recording", () => {
  it("measures 16 kHz mono 16-bit sound by its bytes", () => {
    assert.equal(wavSeconds(wav(2.5)), 2.5);
    assert.equal(wavSeconds(wav(300)), 300);
  });

  it("does not trust the length a file claims", () => {
    const short = wav(1);
    new DataView(short.buffer).setUint32(40, 10_000_000, true);
    assert.equal(wavSeconds(short), 1, "only the bytes that came are counted");
  });

  it("refuses everything else", () => {
    for (const bad of [new Uint8Array(0), new Uint8Array(100), wav(1, { rate: 8000 }), wav(1, { channels: 2 }), wav(1, { bits: 8 }), wav(1, { format: 3 }), wav(0)]) {
      assert.equal(wavSeconds(bad), null);
    }
  });
});

describe("the text that is read aloud", () => {
  it("loses the marks of formatting and the little pictures, keeps the words", () => {
    assert.equal(
      speechTextOf("**Привет!** 🌿\n\n- первое\n- _второе_\n> цитата\n# Заголовок\n[ссылка](https://example.org) и `код` 🙂❤️"),
      "Привет!\n\nпервое\nвторое\nцитата\nЗаголовок\nссылка и код",
    );
    assert.equal(speechTextOf("Телефон 8-800-2000-122 и 112."), "Телефон 8-800-2000-122 и 112.");
  });

  it("is empty when there is nothing to say", () => {
    assert.equal(speechTextOf(" 🌿 ** "), "");
  });

  // Cloud.ru refused some groups of sentences that it read one by one (28.11.2026), so each sentence goes by itself.
  it("is cut into sentences and lines, losing nothing", () => {
    assert.deepEqual(
      splitForSpeech("Первое предложение. Второе? Третье…\nСтрока без точки\n\n1 июня ты написала: «тревога». Да!"),
      ["Первое предложение.", "Второе?", "Третье…", "Строка без точки", "1 июня ты написала: «тревога».", "Да!"],
    );
    assert.deepEqual(splitForSpeech("Было 3.5 часа, потом всё."), ["Было 3.5 часа, потом всё."]);
  });

  it("does not send a part with nothing to pronounce", () => {
    assert.deepEqual(splitForSpeech("Да. — … ."), ["Да."]);
    assert.deepEqual(splitForSpeech(""), []);
  });

  it("cuts a very long sentence at a comma, else a space, and a very long word anywhere", () => {
    assert.deepEqual(splitForSpeech(`${"а".repeat(60)}, ${"б".repeat(60)} ${"в".repeat(30)}.`, 100), [`${"а".repeat(60)},`, `${"б".repeat(60)} ${"в".repeat(30)}.`]);
    const parts = splitForSpeech(`${"слово ".repeat(50)}${"я".repeat(450)}`.trim(), 100);
    assert.ok(parts.every((part) => part.length <= 100 && part.length > 0));
    assert.equal(parts.join("").replace(/\s/gu, ""), `${"слово".repeat(50)}${"я".repeat(450)}`);
  });

  it("halves a part for another try, and leaves a short one whole", () => {
    assert.deepEqual(halveForSpeech("Это первая половина фразы, а это уже вторая половина фразы."), ["Это первая половина фразы,", "а это уже вторая половина фразы."]);
    assert.deepEqual(halveForSpeech("слово слово слово слово слово слово"), ["слово слово слово", "слово слово слово"]);
    assert.equal(halveForSpeech("Короткая фраза."), null);
    assert.equal(halveForSpeech("я".repeat(80)), null);
  });
});

describe("the price in dollars at 90 roubles", () => {
  it("is a kopeck a second for recognising and 0.4148 roubles per thousand characters for speaking", () => {
    assert.ok(Math.abs(dictationCostUsd(60) - 0.6 / 90) < 1e-12);
    assert.ok(Math.abs(dictationCostUsd(60.2) - 0.61 / 90) < 1e-12, "a started second is paid");
    assert.ok(Math.abs(speechCostUsd(2000) - 0.8296 / 90) < 1e-12);
  });
});

// ── the socket ────────────────────────────────────────────────────────────────────────────────────────────────────
const encoder = new TextEncoder();
const decoder = new TextDecoder();

function frame(opcode: number, payload: Uint8Array, fin = true): Uint8Array {
  const length = payload.length;
  const head = length < 126 ? [length] : length < 65536 ? [126, length >> 8, length & 255] : [127, 0, 0, 0, 0, (length >>> 24) & 255, (length >> 16) & 255, (length >> 8) & 255, length & 255];
  return new Uint8Array([(fin ? 0x80 : 0) | opcode, ...head, ...payload]);
}

/** A far end that answers with the given bytes, cut into pieces of `piece` bytes, and keeps what was written to it. */
function fakeStream(incoming: Uint8Array[], piece = 7) {
  const all = new Uint8Array(incoming.reduce((n, part) => n + part.length, 0));
  incoming.reduce((at, part) => (all.set(part, at), at + part.length), 0);
  const written: Uint8Array[] = [];
  let at = 0, closed = false;
  const stream: ByteStream = {
    write: async (data) => { written.push(data); },
    read: async () => {
      if (at >= all.length) return null;
      const next = all.slice(at, at + piece);
      at += next.length;
      return next;
    },
    close: () => { closed = true; },
  };
  return { stream, written, isClosed: () => closed };
}

const accepted = encoder.encode("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n");

function unmasked(data: Uint8Array): { opcode: number; text: string } {
  let length = data[1] & 127, at = 2;
  if (length === 126) { length = (data[2] << 8) | data[3]; at = 4; }
  const mask = data.slice(at, at + 4);
  const body = data.slice(at + 4, at + 4 + length).map((byte, i) => byte ^ mask[i % 4]);
  return { opcode: data[0] & 15, text: decoder.decode(body) };
}

describe("the socket to Cloud.ru", () => {
  it("asks for the upgrade with the key in a header and sends masked text", async () => {
    const far = fakeStream([accepted]);
    const socket = await openWebSocket(far.stream, { host: "example.test", path: "/v1/realtime", headers: { Authorization: "Bearer k" } });
    const request = decoder.decode(far.written[0]);
    assert.match(request, /^GET \/v1\/realtime HTTP\/1\.1\r\nHost: example\.test\r\n/u);
    assert.match(request, /Upgrade: websocket\r\n/u);
    assert.match(request, /Authorization: Bearer k\r\n/u);
    assert.match(request, /Sec-WebSocket-Key: [A-Za-z0-9+/]{22}==\r\n/u);
    await socket.send("привет ".repeat(40));
    assert.deepEqual(unmasked(far.written[1]), { opcode: 1, text: "привет ".repeat(40) });
  });

  it("puts messages together from pieces and fragments, answers a ping, ends at a close", async () => {
    const long = "я".repeat(40_000);
    const far = fakeStream([
      accepted,
      frame(1, encoder.encode("раз")),
      frame(9, encoder.encode("p")),
      frame(1, encoder.encode(long).slice(0, 1001), false),
      frame(0, encoder.encode(long).slice(1001)),
      frame(8, new Uint8Array([3, 232])),
    ], 333);
    const socket = await openWebSocket(far.stream, { host: "h", path: "/", headers: {} });
    assert.equal(await socket.receive(), "раз");
    assert.equal(await socket.receive(), long);
    assert.equal(unmasked(far.written[1]).opcode, 10, "a pong");
    assert.equal(await socket.receive(), null);
  });

  it("fails with the status when the upgrade is refused", async () => {
    const far = fakeStream([encoder.encode("HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n")]);
    await assert.rejects(openWebSocket(far.stream, { host: "h", path: "/", headers: {} }), (error: { status?: number }) => error.status === 403);
    assert.equal(far.isClosed(), true);
  });
});

describe("the two requests to Cloud.ru", () => {
  it("sends the recording as a file to the Russian recogniser and returns its words", async () => {
    let seen: { url: string; headers: Record<string, string>; form: FormData } | undefined;
    const result = await transcribeRussian(wav(1), {
      apiKey: "key",
      fetchImpl: async (url, init) => {
        seen = { url, headers: init.headers, form: init.body };
        return new Response(JSON.stringify({ text: " Привет. " }), { status: 200 });
      },
    });
    assert.equal(result, "Привет.");
    assert.equal(seen?.url, "https://foundation-models.api.cloud.ru/v1/audio/transcriptions");
    assert.equal(seen?.headers.Authorization, "Bearer key");
    assert.equal(seen?.form.get("model"), "GigaChat/GigaASR");
    assert.equal(seen?.form.get("language"), "ru");
    assert.equal((seen?.form.get("file") as Blob).size, wav(1).length);
  });

  it("reports the status of a refusal, and an unreadable answer", async () => {
    const refuse = async () => new Response("{}", { status: 403 });
    await assert.rejects(transcribeRussian(wav(1), { apiKey: "k", fetchImpl: refuse }), (e: CloudruVoiceError) => e.status === 403);
    const odd = async () => new Response("{}", { status: 200 });
    await assert.rejects(transcribeRussian(wav(1), { apiKey: "k", fetchImpl: odd }), CloudruVoiceError);
  });

  const events = (...list: unknown[]) => {
    const queue = list.map((event) => JSON.stringify(event));
    const sent: string[] = [];
    return { sent, socket: { send: async (text: string) => { sent.push(text); }, receive: async () => queue.shift() ?? null, close: () => {} } };
  };

  it("asks for speech in the documented shape and hands on the sound as it comes", async () => {
    const far = events(
      { type: "response.created" },
      { type: "response.output_audio.delta", delta: btoa("ab") },
      { type: "response.output_audio.delta", delta: btoa("cd") },
      { type: "response.done", response: { status: "completed" } },
    );
    const got: number[] = [];
    await speakPart(far.socket, "Я здесь.", "Bab-Energetic", (audio) => { got.push(...audio); });
    assert.deepEqual(got, [97, 98, 99, 100]);
    assert.deepEqual(JSON.parse(far.sent[0]), {
      type: "response.create", model: "GigaChat/SaluteSpeech",
      response: {
        output_modalities: ["audio"],
        audio: { output: { format: { type: "audio/pcm", rate: 24000 }, voice: "Bab-Energetic", speed: 1 } },
        input: [{ type: "message", role: "user", content: [{ type: "input_text", text: "Я здесь." }] }],
      },
    });
  });

  it("fails on an error, a failed response, and a connection that ends early", async () => {
    for (const far of [
      events({ type: "error", error: { message: "no" } }),
      events({ type: "response.done", response: { status: "failed" } }),
      events({ type: "response.output_audio.delta", delta: btoa("ab") }),
    ]) {
      await assert.rejects(speakPart(far.socket, "т", "Bab-Energetic", () => {}), CloudruVoiceError);
    }
  });

  it("tells a refusal of the text itself («Speech synthesis failed», 04.12.2026) from the other errors, and names the kind of the error without any text", async () => {
    const refusal = events({ type: "error", error: { type: "server_error", code: "upstream_error", message: "Speech synthesis failed" } });
    await assert.rejects(speakPart(refusal.socket, "т", "Bab-Energetic", () => {}), (e: CloudruVoiceError) =>
      e.textRefused === true && e.message === "speech refused (server_error/upstream_error)" && e.status === undefined);
    const busy = events({ type: "error", error: { type: "rate_limit_error", code: "rate_limit_exceeded", message: "slow down" } });
    await assert.rejects(speakPart(busy.socket, "т", "Bab-Energetic", () => {}), (e: CloudruVoiceError) =>
      e.textRefused === false && e.message === "speech refused (rate_limit_error/rate_limit_exceeded)");
    const bare = events({ type: "error" }, { type: "error", error: { type: "Ёлки текст!", code: 7 } });
    await assert.rejects(speakPart(bare.socket, "т", "Bab-Energetic", () => {}), (e: CloudruVoiceError) => e.textRefused === false && e.message === "speech refused");
    await assert.rejects(speakPart(events({ type: "error", error: { type: "Ёлки текст!", code: 7 } }).socket, "т", "Bab-Energetic", () => {}), (e: CloudruVoiceError) => e.message === "speech refused");
  });
});
