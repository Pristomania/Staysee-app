import { VOICE_PACK } from '../plans';

/** The minutes of voice on the server as the function «voice» tells them. */
export interface VoiceMinutes {
  unlimited: boolean;
  limitSeconds: number | null;
  planSecondsLeft: number | null;
  packSecondsLeft: number;
}

/** The notice comes when this much of voice is left (the owner's decision of 29.11.2026). */
export const VOICE_WARN_SECONDS = 300;

function minutesWord(count: number): string {
  const last = count % 10;
  if (count % 100 >= 11 && count % 100 <= 14) return 'минут';
  if (last === 1) return 'минута';
  if (last >= 2 && last <= 4) return 'минуты';
  return 'минут';
}

/** Whole minutes, never more than there is; a rest under a minute is said in words. */
const amount = (seconds: number) => (seconds > 0 && seconds < 60 ? 'меньше минуты' : String(Math.floor(seconds / 60)));

/** The line of the cabinet; null when there is nothing to count. */
export function voiceMinutesLine(minutes: VoiceMinutes | null): string | null {
  if (!minutes) return null;
  if (minutes.unlimited || minutes.limitSeconds === null || minutes.planSecondsLeft === null) return 'Голос: без ограничений';
  const total = Math.round(minutes.limitSeconds / 60);
  const plan = `Голос: осталось ${amount(minutes.planSecondsLeft)} из ${total} минут`;
  return minutes.packSecondsLeft > 0 ? `${plan} · докупленных ${amount(minutes.packSecondsLeft)}` : plan;
}

/** The same line by line: the bought minutes on a line of their own, only when there are some (owner, 05.12.2026). */
export function voiceMinutesLines(minutes: VoiceMinutes | null): string[] {
  const line = voiceMinutesLine(minutes);
  if (!minutes || line === null) return [];
  if (minutes.unlimited || minutes.limitSeconds === null || minutes.planSecondsLeft === null || minutes.packSecondsLeft <= 0) return [line];
  const whole = Math.floor(minutes.packSecondsLeft / 60);
  return [line.split(' · ')[0], `Докупленных: ${minutes.packSecondsLeft < 60 ? amount(minutes.packSecondsLeft) : `${whole} ${minutesWord(whole)}`}`];
}

/**
 * The money of the voice is spent while minutes are still left (owner, 03.12.2026): the reserve costs more than the main host, so the money
 * of a plan's minutes can end first. The person is then told to write to support, as with the spending ceiling of the chat.
 */
export const VOICE_PAUSED_TEXT = 'Приложение пока в бета-тестировании, поэтому голос приостановлен. Нажмите «Сообщить в поддержку», и мы восстановим доступ.';

export function voicePaused(status: { dictation: { reason: string | null }; speech: { reason: string | null } } | null): boolean {
  return status?.dictation.reason === 'voice_cost_cap' || status?.speech.reason === 'voice_cost_cap';
}

export function voiceNotice(minutes: VoiceMinutes | null): { kind: 'low' | 'out'; text: string } | null {
  if (!minutes || minutes.unlimited || minutes.planSecondsLeft === null) return null;
  const left = minutes.planSecondsLeft + minutes.packSecondsLeft;
  if (left > VOICE_WARN_SECONDS) return null;
  const more = `Можно докупить ещё ${VOICE_PACK.seconds / 60} минут.`;
  if (left <= 0) return { kind: 'out', text: `Минуты голоса закончились. Диктовка теперь распознаётся на вашем устройстве. ${more}` };
  const count = Math.ceil(left / 60);
  return { kind: 'low', text: left < 60 ? `Остаётся меньше минуты голоса. ${more}` : `Остаётся ${count} ${minutesWord(count)} голоса. ${more}` };
}

/** After a recording the function says how much is left in all: the plan's minutes went first. */
export function afterDictation(minutes: VoiceMinutes, remainingSeconds: number | null): VoiceMinutes {
  if (minutes.unlimited || minutes.planSecondsLeft === null || remainingSeconds === null) return minutes;
  const used = Math.max(0, minutes.planSecondsLeft + minutes.packSecondsLeft - remainingSeconds);
  const planSecondsLeft = Math.max(0, minutes.planSecondsLeft - used);
  return { ...minutes, planSecondsLeft, packSecondsLeft: Math.max(0, remainingSeconds - planSecondsLeft) };
}
