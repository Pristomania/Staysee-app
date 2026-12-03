/**
 * The voices of Stacy the premium plan chooses among (owner, 03.12.2026). People see a short description and never a name: there is one name,
 * «Стейси». The ids, labels and descriptions mirror supabase/functions/_shared/voice/voiceCatalog.ts (a test compares them); the sound
 * itself is made on the server, from the id.
 */

export interface VoiceChoice {
  id: string;
  label: string;
  description: string;
  sex: 'f' | 'm';
}

export const DEFAULT_VOICE_ID = 'confident';

export const VOICE_CHOICES: readonly VoiceChoice[] = [
  { id: 'confident', label: 'Уверенный', description: 'Женский голос, спокойная уверенная манера', sex: 'f' },
  { id: 'warm', label: 'Тёплый', description: 'Женский голос, дружелюбный, с живыми интонациями', sex: 'f' },
  { id: 'young', label: 'Молодой', description: 'Женский голос, молодой и яркий', sex: 'f' },
  { id: 'calm_male', label: 'Спокойный мужской', description: 'Мужской голос, размеренный и ровный', sex: 'm' },
  { id: 'lively_male', label: 'Живой мужской', description: 'Мужской голос, молодой и живой', sex: 'm' },
];

export function isVoiceChoiceId(value: unknown): value is string {
  return typeof value === 'string' && VOICE_CHOICES.some((choice) => choice.id === value);
}
