/**
 * Cloud.ru prices with VAT (catalog of 28.11.2026), counted in dollars at 90 roubles, the way the other Cloud.ru costs
 * are counted (openRouterPricing.ts).
 */

export const DICTATION_MODEL = "GigaChat/GigaASR";
export const SPEECH_MODEL = "GigaChat/SaluteSpeech";

const ROUBLES_PER_DOLLAR = 90;
const DICTATION_ROUBLES_PER_SECOND = 0.01;
const SPEECH_ROUBLES_PER_1000_CHARS = 0.4148;

export function dictationCostUsd(seconds: number): number {
  return (Math.ceil(seconds) * DICTATION_ROUBLES_PER_SECOND) / ROUBLES_PER_DOLLAR;
}

export function speechCostUsd(characters: number): number {
  return ((characters / 1000) * SPEECH_ROUBLES_PER_1000_CHARS) / ROUBLES_PER_DOLLAR;
}
