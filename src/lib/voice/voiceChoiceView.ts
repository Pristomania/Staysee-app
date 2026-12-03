import { DEFAULT_VOICE_ID, isVoiceChoiceId } from '../voiceCatalog';
import type { VoiceStatus } from './voiceClient';

/**
 * What the cabinet shows about the voice of «Слушать» (owner, 03.12.2026): the premium plan chooses among a few voices, the other plans
 * are offered to go up, an account without the voice at all sees nothing, so that no voice is promised where it does not exist.
 */
export type VoiceChoiceView =
  | { kind: 'hidden' }
  | { kind: 'locked' }
  | { kind: 'choose'; current: string };

export function voiceChoiceView(status: VoiceStatus | null): VoiceChoiceView {
  const voice = status?.voice;
  if (!voice || typeof voice.canChoose !== 'boolean') return { kind: 'hidden' };
  if (!voice.canChoose) return { kind: 'locked' };
  return { kind: 'choose', current: isVoiceChoiceId(voice.current) ? voice.current : DEFAULT_VOICE_ID };
}

/** The short sample of a voice, made once from the voices of the main provider and kept with the app. */
export function voiceSampleUrl(id: string): string {
  return `/voice-samples/${id}.mp3`;
}

export const VOICE_CHOICE_COPY = {
  title: 'Голос Стейси',
  lead: 'Каким голосом Стейси читает ответы вслух.',
  lockedHint: 'Голос, которым Стейси читает ответы вслух, можно выбрать на премиуме.',
  listen: 'Послушать',
  stop: 'Остановить',
  saving: 'Сохраняю…',
  saved: 'Сохранено',
  failed: 'Не получилось сохранить. Попробуйте ещё раз.',
  notInPlan: 'Выбор голоса есть на премиуме.',
} as const;

/** What to say when the server refuses to keep the choice. */
export function voiceChoiceFailureText(code: string | null): string {
  return code === 'not_in_plan' ? VOICE_CHOICE_COPY.notInPlan : VOICE_CHOICE_COPY.failed;
}
