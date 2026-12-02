/**
 * The «the model does not answer» text of the server is the one the app knows (02.12.2026): the app decides by exact match whether a
 * text is a real reply or a calm error, so a difference of one letter would save the error as a reply of the assistant.
 * Run: npx tsx supabase/functions/_shared/calmErrors.cases.test.ts
 */
import assert from "node:assert/strict";
import { register } from "node:module";
import { describe, it } from "node:test";

// cost.ts uses Deno-style `npm:` specifiers; remap them for local tsx (same as plans.cases.test.ts).
register(
  `data:text/javascript,${encodeURIComponent(`
export async function resolve(specifier, context, nextResolve) {
  if (typeof specifier === "string" && specifier.startsWith("npm:")) {
    const rest = specifier.slice(4);
    const bare = rest.startsWith("@") ? "@" + rest.slice(1).split("@")[0] : rest.split("@")[0];
    return nextResolve(bare, context);
  }
  return nextResolve(specifier, context);
}
`)}`,
);
const g = globalThis as typeof globalThis & { Deno?: { env: { get: (key: string) => string | undefined } } };
if (!g.Deno) g.Deno = { env: { get: () => undefined } };

const { SERVER_CALM_ERROR_TEXTS, UNAVAILABLE_REPLY, isServerCalmFallback } = await import("../../../src/lib/ai/calmFallback.ts");
const { CALM_ERRORS } = await import("./cost.ts");

describe("calm error texts of the server and of the app", () => {
  it("«unavailable» is the same text on both sides, and is warm: no explanation, no time", () => {
    assert.equal(CALM_ERRORS.unavailable, UNAVAILABLE_REPLY);
    assert.equal(SERVER_CALM_ERROR_TEXTS[0], CALM_ERRORS.unavailable);
    assert.doesNotMatch(CALM_ERRORS.unavailable, /\d|технически|занимает/);
    assert.match(CALM_ERRORS.unavailable, /поддержк/);
    assert.match(CALM_ERRORS.unavailable, /не списалось из лимита/);
    assert.doesNotMatch(CALM_ERRORS.unavailable, /не потрачен/);
  });

  it("the text before 03.12.2026 is still known to the app (an old server, or an app opened before the change)", () => {
    const before = "Сейчас у меня технические работы — я ненадолго пропала. Обычно это занимает несколько минут. Твоё сообщение не потрачено и осталось в поле ввода: загляни через 10–15 минут и отправь его ещё раз. Если я не отвечу больше часа, напиши в поддержку.";
    assert.ok(isServerCalmFallback(before));
    assert.ok(SERVER_CALM_ERROR_TEXTS.includes(before));
  });

  it("the text of the first hours of 03.12.2026 (it explained the technical works) is still known to the app", () => {
    const explaining = "Сейчас у меня технические работы — я ненадолго пропала. Обычно это занимает несколько минут. Твой текст остался в поле ввода, и сообщение не списалось из лимита. Загляни через 10–15 минут и отправь его ещё раз. Если я не отвечу больше часа, напиши в поддержку.";
    assert.ok(isServerCalmFallback(explaining));
    assert.ok(SERVER_CALM_ERROR_TEXTS.includes(explaining));
  });

  it("every calm text the server can send in place of a reply is known to the app", () => {
    for (const key of ["unavailable", "replyNotRecovered", "rateLimit", "suspended"] as const) {
      assert.ok(isServerCalmFallback(CALM_ERRORS[key]), `${key} is not in the list of the app`);
    }
  });
});
