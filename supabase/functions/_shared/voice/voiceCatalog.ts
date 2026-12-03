/**
 * The voices of Stacy (owner, 03.12.2026). Cloud.ru has nine; the premium plan chooses among five, and the people see only a short
 * description, never a name (there is one name, «Стейси»). Every voice has a reserve on Yandex that takes its place by itself when
 * Cloud.ru does not answer; the owner chose them by ear: one female for all the female voices and one male for the male ones. The pace is
 * brought to the voice of Cloud.ru with the speed (Yandex speaks slower than Cloud.ru; the new family «livetts» accepts 0.9-1.2 only).
 * The labels and the descriptions are mirrored in src/lib/voiceCatalog.ts (a test compares them).
 */

export type VoiceHost = "cloudru" | "yandex";

export interface VoiceReserve {
  /** «general»: the old family of SpeechKit; «livetts»: the new one, with a model of its own in the request. */
  model: "general" | "livetts";
  voice: string;
  role?: string;
  speed: number;
}

export interface VoiceOption {
  id: string;
  label: string;
  description: string;
  sex: "f" | "m";
  /** The name the realtime speech of Cloud.ru knows (documentation: «Озвучить текст через Realtime API»). */
  cloudru: string;
  reserve: VoiceReserve;
}

export const DEFAULT_VOICE_ID = "confident";

const FEMALE_RESERVE: VoiceReserve = { model: "livetts", voice: "vera", role: "support", speed: 0.9 };
const maleReserve = (speed: number): VoiceReserve => ({ model: "general", voice: "alexander", role: "good", speed });

export const VOICE_OPTIONS: readonly VoiceOption[] = [
  { id: "confident", label: "Уверенный", description: "Женский голос, спокойная уверенная манера", sex: "f", cloudru: "Bab-Energetic", reserve: FEMALE_RESERVE },
  { id: "warm", label: "Тёплый", description: "Женский голос, дружелюбный, с живыми интонациями", sex: "f", cloudru: "Bab-Freespeech", reserve: FEMALE_RESERVE },
  { id: "young", label: "Молодой", description: "Женский голос, молодой и яркий", sex: "f", cloudru: "Gli-Freespeech", reserve: FEMALE_RESERVE },
  { id: "calm_male", label: "Спокойный мужской", description: "Мужской голос, размеренный и ровный", sex: "m", cloudru: "Tsb-Freespeech", reserve: maleReserve(1.1) },
  { id: "lively_male", label: "Живой мужской", description: "Мужской голос, молодой и живой", sex: "m", cloudru: "Mer-Operator", reserve: maleReserve(1.15) },
];

export function isVoiceId(value: unknown): value is string {
  return typeof value === "string" && VOICE_OPTIONS.some((option) => option.id === value);
}

/** The voice of the id; the main one when the id is unknown or missing (a voice taken out of the list never leaves a person silent). */
export function voiceOption(id: string | null | undefined): VoiceOption {
  return VOICE_OPTIONS.find((option) => option.id === id) ?? VOICE_OPTIONS[0];
}
