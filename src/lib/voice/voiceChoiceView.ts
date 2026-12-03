import { DEFAULT_VOICE_ID, isVoiceChoiceId } from '../voiceCatalog';
import type { VoiceStatus } from './voiceClient';

/**
 * What a conversation shows about the voice of «Слушать» (owner, 03.12.2026): the voice belongs to the conversation. The premium plan is asked
 * at the first «Слушать» in it («Выбрать» or «Отложить») and changes the voice from the menu of the conversation; the other plans see the item
 * with a lock and are offered to go up; an account without the voice at all sees nothing, so that no voice is promised where it does not exist.
 */
export type VoiceChoiceView =
  | { kind: 'hidden' }
  | { kind: 'locked' }
  | { kind: 'choose'; current: string; chosen: boolean };

export function voiceChoiceView(status: VoiceStatus | null): VoiceChoiceView {
  const voice = status?.voice;
  if (!voice || typeof voice.canChoose !== 'boolean') return { kind: 'hidden' };
  if (!voice.canChoose) return { kind: 'locked' };
  return {
    kind: 'choose',
    current: isVoiceChoiceId(voice.current) ? voice.current : DEFAULT_VOICE_ID,
    chosen: voice.chosen === true,
  };
}

/** The first «Слушать» of a conversation asks which voice to read in, once. */
export function voiceNeedsChoice(view: VoiceChoiceView): boolean {
  return view.kind === 'choose' && !view.chosen;
}

/** The short sample of a voice, made once from the voices of the main provider and kept with the app. */
export function voiceSampleUrl(id: string): string {
  return `/voice-samples/${id}.mp3`;
}

export const VOICE_CHOICE_COPY = {
  /** The item of the menu of the conversation. */
  menuItem: 'Голос Стейси',
  title: 'Голос Стейси в этой беседе',
  lead: 'Нажми на голос, чтобы выбрать его. В каждой беседе голос свой.',
  lockedHint: 'Доступно только на премиуме.',
  listen: 'Послушать',
  stop: 'Остановить',
  /** Closes the list: there is no button to confirm, a voice is kept at the touch. */
  cross: 'Закрыть',
  /** Next to the ticked voice: the word that tells the touch took. */
  chosen: 'Выбран',
  saving: 'Сохраняю…',
  failed: 'Не получилось сохранить. Попробуй ещё раз.',
  notInPlan: 'Выбор голоса есть на премиуме.',
  /** The first «Слушать» of a conversation. */
  firstTitle: 'Каким голосом читать эту беседу?',
  firstHint: 'Если отложить, ответы прочитает основной голос. Поменять можно в любой момент.',
  firstChoose: 'Выбрать',
  firstLater: 'Отложить',
} as const;

/** What to say when the server refuses to keep the choice. */
export function voiceChoiceFailureText(code: string | null): string {
  return code === 'not_in_plan' ? VOICE_CHOICE_COPY.notInPlan : VOICE_CHOICE_COPY.failed;
}
