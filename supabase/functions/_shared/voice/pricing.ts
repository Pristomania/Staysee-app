/**
 * Cloud.ru prices with VAT (catalog of 28.11.2026) and the prices of the reserve on Yandex (03.12.2026), counted in dollars at 90
 * roubles, the way the other costs are counted (openRouterPricing.ts).
 */

export const DICTATION_MODEL = "GigaChat/GigaASR";
export const SPEECH_MODEL = "GigaChat/SaluteSpeech";
/** The reserve on Yandex SpeechKit: what the cost log names it. */
export const YANDEX_DICTATION_MODEL = "yandex/speechkit-stt";
export const YANDEX_SPEECH_MODEL = "yandex/speechkit-tts";

const ROUBLES_PER_DOLLAR = 90;
const DICTATION_ROUBLES_PER_SECOND = 0.01;
const SPEECH_ROUBLES_PER_1000_CHARS = 0.4148;
/** SpeechKit v3: a request of up to 250 signs; recognition: a started 15 seconds (prices with VAT of 02.12.2026). The price of the new family
 * (livetts) through this request is not in the price list: it is counted at the price of the old one, never lower. */
const YANDEX_SPEECH_ROUBLES_PER_REQUEST = 0.1626;
const YANDEX_DICTATION_ROUBLES_PER_15_SECONDS = 0.1626;
const YANDEX_DICTATION_PIECE_SECONDS = 25;

export function dictationCostUsd(seconds: number): number {
  return (Math.ceil(seconds) * DICTATION_ROUBLES_PER_SECOND) / ROUBLES_PER_DOLLAR;
}

export function speechCostUsd(characters: number): number {
  return ((characters / 1000) * SPEECH_ROUBLES_PER_1000_CHARS) / ROUBLES_PER_DOLLAR;
}

/** Every part spoken is one request of Yandex. */
export function yandexSpeechCostUsd(parts: number): number {
  return (parts * YANDEX_SPEECH_ROUBLES_PER_REQUEST) / ROUBLES_PER_DOLLAR;
}

/** A dictation goes in pieces of 25 seconds, and every piece is paid by the started 15 seconds. */
export function yandexDictationCostUsd(seconds: number): number {
  let left = Math.max(0, seconds);
  let units = 0;
  while (left > 0) {
    const piece = Math.min(YANDEX_DICTATION_PIECE_SECONDS, left);
    units += Math.ceil(piece / 15);
    left -= piece;
  }
  return (units * YANDEX_DICTATION_ROUBLES_PER_15_SECONDS) / ROUBLES_PER_DOLLAR;
}
