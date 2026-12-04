/**
 * The short walk through the real buttons at the first visit (owner, 04.12.2026): a button is lit, a few words say what it is for,
 * «Далее» goes on, «Закрыть» ends it for good. It is not a text page: the words are short, the buttons are the real ones, the steps
 * follow the plan, and the whole walk fits into a minute. «Отправить» is never explained.
 *
 * Two parts, because the buttons live on two screens: the list of conversations («list») and the conversation («chat»). Each part is
 * shown once to an account on a device; «Закрыть» ends both. The memory of the device is the only place that remembers it, so when
 * that memory is closed or broken the tour is NOT shown (a walk that comes back at every visit would be intrusive).
 */

export type TourPart = 'list' | 'chat';

/** The lit buttons. Each one has `data-tour="<target>"` on the real element (a test keeps the two in step). */
export const TOUR_TARGETS = ['theme', 'size', 'cabinet', 'new-chat', 'notes', 'dynamics', 'dictation', 'voice-choice', 'listen'] as const;
export type TourTarget = (typeof TOUR_TARGETS)[number];

/** What the plan of the person allows, as far as the tour cares. */
export interface TourAccess {
  /** The weekly dynamics of a conversation. */
  dynamics: boolean;
  /** «Итоги месяца» inside the dynamics (premium). */
  monthSummary: boolean;
  /** Dictation by voice. */
  voiceInput: boolean;
  /** Choice of the voice of the answers and «Слушать» (premium). */
  voiceChoice: boolean;
}

/** For the part that does not depend on the plan. */
export const TOUR_ACCESS_NONE: TourAccess = { dynamics: false, monthSummary: false, voiceInput: false, voiceChoice: false };

export interface TourStep {
  target: TourTarget;
  text: string;
  /** What this button is called inside the «⋯» menu of a narrow screen, where several actions share one button. */
  menuLabel?: string;
}

/** A part must stay short: at about six seconds a step the whole walk is under a minute. */
export const TOUR_MAX_STEPS = 6;
export const TOUR_TEXT_MAX_CHARS = 64;

const STEP = {
  theme: { target: 'theme', text: 'Тема: выберите, что приятнее глазу.' },
  size: { target: 'size', text: 'Размер: сделайте всё крупнее или мельче.' },
  cabinet: { target: 'cabinet', text: 'Здесь подсказка, как начать беседу, и ваши разделы.' },
  newChat: { target: 'new-chat', text: 'Здесь начинается новая беседа.' },
  notes: { target: 'notes', text: 'Записки: ваши личные заметки.', menuLabel: 'записки' },
  dynamicsWeek: { target: 'dynamics', text: 'Динамика: что меняется в беседе за неделю.', menuLabel: 'динамика' },
  dynamicsMonth: { target: 'dynamics', text: 'Динамика: что меняется за неделю и за месяц.', menuLabel: 'динамика' },
  voiceChoice: { target: 'voice-choice', text: 'Голос: выберите, как Стейси читает ответы.', menuLabel: 'выбор голоса' },
  listen: { target: 'listen', text: '«Слушать»: Стейси прочитает ответ вслух.' },
  dictation: { target: 'dictation', text: 'Голос: говорите, а текст появится сам.' },
} as const satisfies Record<string, TourStep>;

/** The steps of one part for one plan, in the order the eye goes over the screen (top to bottom). */
export function tourStepsFor(part: TourPart, access: TourAccess): TourStep[] {
  if (part === 'list') return [STEP.theme, STEP.size, STEP.cabinet, STEP.newChat];
  const steps: TourStep[] = [];
  if (access.dynamics) steps.push(access.monthSummary ? STEP.dynamicsMonth : STEP.dynamicsWeek);
  steps.push(STEP.notes);
  if (access.voiceChoice) steps.push(STEP.voiceChoice, STEP.listen);
  if (access.voiceInput) steps.push(STEP.dictation);
  return steps;
}

// ── What the device remembers ──────────────────────────────────────────────────────────────────

/** The part of `localStorage` the tour needs; a test hands a plain object instead. */
export interface TourStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface TourState {
  /** The part is finished (or the tour was closed): do not show it. */
  list: boolean;
  chat: boolean;
}

export function tourStorageKey(userId: string): string {
  return `staysee-tour-v1:${userId}`;
}

const NOTHING_MORE: TourState = { list: true, chat: true };

export function readTourState(store: TourStore, userId: string): TourState {
  try {
    const raw = store.getItem(tourStorageKey(userId));
    if (raw === null) return { list: false, chat: false };
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return NOTHING_MORE;
    const value = parsed as Record<string, unknown>;
    return { list: value.list === true, chat: value.chat === true };
  } catch {
    // A closed or spoiled memory cannot tell what was shown; the tour stays quiet rather than coming back at every visit.
    return NOTHING_MORE;
  }
}

function write(store: TourStore, userId: string, state: TourState): void {
  try {
    store.setItem(tourStorageKey(userId), JSON.stringify(state));
  } catch {
    /* Nothing to do: the next read of a closed memory already says «do not show». */
  }
}

export function markTourPartDone(store: TourStore, userId: string, part: TourPart): void {
  const state = readTourState(store, userId);
  if (state[part]) return;
  write(store, userId, { ...state, [part]: true });
}

/** «Закрыть» ends the whole tour, not only the part on the screen. */
export function markTourClosed(store: TourStore, userId: string): void {
  write(store, userId, NOTHING_MORE);
}

// ── Where things go on the screen ──────────────────────────────────────────────────────────────

export interface Box { top: number; left: number; width: number; height: number }
export interface Size { width: number; height: number }

/** The light around a button: a little wider than the button itself. */
export function spotlightBox(target: Box, pad = 6): Box {
  return { top: target.top - pad, left: target.left - pad, width: target.width + pad * 2, height: target.height + pad * 2 };
}

/** The card with the words: under the button if it fits, else above it, always inside the screen. */
export function placeCard(target: Box, card: Size, viewport: Size, gap = 12, margin = 12): { top: number; left: number } {
  const maxLeft = Math.max(margin, viewport.width - card.width - margin);
  const left = Math.min(Math.max(target.left + target.width / 2 - card.width / 2, margin), maxLeft);
  const below = target.top + target.height + gap;
  if (below + card.height <= viewport.height - margin) return { top: below, left };
  const above = target.top - gap - card.height;
  if (above >= margin) return { top: above, left };
  return { top: Math.max(margin, viewport.height - card.height - margin), left };
}

// ── From steps to what is really on the screen ─────────────────────────────────────────────────

/** The caption of the «⋯» button, behind which several actions are folded on a narrow screen. */
export function menuCaption(labels: readonly string[]): string {
  const list = labels.length <= 1 ? labels.join('') : `${labels.slice(0, -1).join(', ')} и ${labels[labels.length - 1]}`;
  return `В меню «⋯»: ${list}.`;
}

export interface TourStop<T> {
  target: TourTarget;
  element: T;
  text: string;
}

/**
 * Keeps only the steps whose button is really on the screen. Actions folded into one «⋯» button become one stop with one caption,
 * and a button is never lit twice.
 */
export function resolveTourStops<T>(
  steps: readonly TourStep[],
  find: (target: TourTarget) => T | null,
  isMenu: (element: T) => boolean,
): TourStop<T>[] {
  const stops: Array<TourStop<T> & { labels: string[] | null }> = [];
  for (const step of steps) {
    const element = find(step.target);
    if (element === null) continue;
    const folded = step.menuLabel !== undefined && isMenu(element);
    const same = stops.find((stop) => stop.element === element);
    if (same) {
      if (folded && same.labels && step.menuLabel) same.labels.push(step.menuLabel);
      continue;
    }
    stops.push({ target: step.target, element, text: step.text, labels: folded && step.menuLabel ? [step.menuLabel] : null });
  }
  return stops.map(({ labels, ...stop }) => (labels ? { ...stop, text: menuCaption(labels) } : stop));
}
