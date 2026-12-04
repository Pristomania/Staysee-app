/**
 * The short walk through the real buttons at the first visit (owner, 04.12.2026): a button is lit, a few words say what it is for,
 * «Далее» goes on, «Закрыть» ends it for good. It is not a text page: the words are short, the buttons are the real ones, the steps
 * follow the plan, and «Отправить» is never explained.
 *
 * It is one walk that goes with the person from screen to screen (owner, 04.12.2026, after the first try): pressing the lit button
 * works as «Далее» and the walk follows to the next screen; «Далее» on a button that leads away presses it for the person and brings
 * them back afterwards. Two parts, because the walk starts in two places: the list of conversations («list») and a conversation
 * («chat»). Each part is shown once to an account on a device; «Закрыть» ends both. The memory of the device is the only place that
 * remembers it, so when that memory is closed or broken the tour is NOT shown (a walk that comes back at every visit would be intrusive).
 */

export type TourPart = 'list' | 'chat';

/** The screens of the application that the walk visits (the names are those of the application). */
export type TourScreen = 'main' | 'profile' | 'chat' | 'conversation-notes' | 'conversation-dynamics';

/** The lit buttons. Each one has `data-tour="<target>"` on the real element (a test keeps the two in step). */
export const TOUR_TARGETS = [
  'theme', 'size', 'cabinet', 'cabinet-sections',
  'dictation', 'listen', 'voice-choice', 'notes', 'notes-add', 'dynamics', 'dynamics-create',
] as const;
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

export interface TourStop {
  target: TourTarget;
  /** The screen on which the button is. */
  screen: TourScreen;
  text: string;
  /** The button leads to another screen: pressing it works as «Далее», and «Далее» presses it for the person. */
  go?: boolean;
  /** «Далее» takes the person back to the screen they came from. */
  back?: boolean;
}

/** A part must stay short: at about six seconds a step it is well under a minute. */
export const TOUR_MAX_STEPS = 7;
export const TOUR_TEXT_MAX_CHARS = 64;

const STOP = {
  theme: { target: 'theme', screen: 'main', text: 'Тема: выберите, что приятнее глазу.' },
  size: { target: 'size', screen: 'main', text: 'Размер: сделайте всё крупнее или мельче.' },
  cabinet: { target: 'cabinet', screen: 'main', text: 'Контекст: нажмите, там разделы и подсказки.', go: true },
  cabinetSections: { target: 'cabinet-sections', screen: 'profile', text: 'Здесь «Как начать беседу», записки и динамика.' },
  dictation: { target: 'dictation', screen: 'chat', text: 'Голос: говорите, а текст появится сам.' },
  listen: { target: 'listen', screen: 'chat', text: '«Слушать»: Стейси прочитает ответ вслух.' },
  voiceChoice: { target: 'voice-choice', screen: 'chat', text: 'Голос: выберите, как Стейси читает ответы.' },
  notes: { target: 'notes', screen: 'chat', text: 'Записки: ваши личные заметки. Нажмите.', go: true },
  notesAdd: { target: 'notes-add', screen: 'conversation-notes', text: 'Здесь вы записываете мысль.', back: true },
  dynamicsWeek: { target: 'dynamics', screen: 'chat', text: 'Динамика: что меняется за неделю. Нажмите.', go: true },
  dynamicsMonth: { target: 'dynamics', screen: 'chat', text: 'Динамика: что меняется за неделю и за месяц. Нажмите.', go: true },
  dynamicsCreate: { target: 'dynamics-create', screen: 'conversation-dynamics', text: 'Здесь создаётся динамика недели.' },
} as const satisfies Record<string, TourStop>;

/** The steps of one part for one plan, in the order of the walk: first what stays in the conversation, then what leads away. */
export function journeyFor(part: TourPart, access: TourAccess): TourStop[] {
  if (part === 'list') return [STOP.theme, STOP.size, STOP.cabinet, STOP.cabinetSections];
  const stops: TourStop[] = [];
  if (access.voiceInput) stops.push(STOP.dictation);
  if (access.voiceChoice) stops.push(STOP.listen, STOP.voiceChoice);
  stops.push(STOP.notes, STOP.notesAdd);
  if (access.dynamics) stops.push(access.monthSummary ? STOP.dynamicsMonth : STOP.dynamicsWeek, STOP.dynamicsCreate);
  return stops;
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

/** The part that begins on this screen, if the person has not seen it: the list begins on the list, the conversation on a conversation. */
export function partToStart(screen: string, state: TourState): TourPart | null {
  if (screen === 'main' && !state.list) return 'list';
  if (screen === 'chat' && !state.chat) return 'chat';
  return null;
}

// ── Where things go on the screen ──────────────────────────────────────────────────────────────

export interface Box { top: number; left: number; width: number; height: number }
export interface Size { width: number; height: number }

/** The light around a button: a little wider than the button itself. */
export function spotlightBox(target: Box, pad = 6): Box {
  return { top: target.top - pad, left: target.left - pad, width: target.width + pad * 2, height: target.height + pad * 2 };
}

/**
 * The card with the words: under the button if it fits, else above it, always inside the screen. When the lit button is a row of an
 * open menu, `avoid` is the whole menu: the card then keeps clear of all of it, not only of the row.
 */
export function placeCard(target: Box, card: Size, viewport: Size, avoid?: Box, gap = 12, margin = 12): { top: number; left: number } {
  const maxLeft = Math.max(margin, viewport.width - card.width - margin);
  const left = Math.min(Math.max(target.left + target.width / 2 - card.width / 2, margin), maxLeft);
  const top = avoid ? Math.min(target.top, avoid.top) : target.top;
  const bottom = avoid ? Math.max(target.top + target.height, avoid.top + avoid.height) : target.top + target.height;
  const below = bottom + gap;
  if (below + card.height <= viewport.height - margin) return { top: below, left };
  const above = top - gap - card.height;
  if (above >= margin) return { top: above, left };
  return { top: Math.max(margin, viewport.height - card.height - margin), left };
}

// ── Which real button to light ─────────────────────────────────────────────────────────────────

export interface TourCandidate<T> {
  element: T;
  /** Really on the screen (a narrow screen and a wide one each have their own button; the other one is hidden). */
  shown: boolean;
  /** The «⋯» button that holds the action on a narrow screen, not the action itself. */
  menu: boolean;
  inView: boolean;
}

/**
 * The button to light for a step. A row of an open menu wins over the «⋯» button that holds it; a button in view wins over one
 * out of view; among equals the last one (the latest answer). `viaMenu` says the «⋯» button was picked (the menu is still closed).
 */
export function pickTourElement<T>(candidates: readonly TourCandidate<T>[]): { element: T; viaMenu: boolean } | null {
  const shown = candidates.filter((candidate) => candidate.shown);
  for (const wantMenu of [false, true]) {
    const group = shown.filter((candidate) => candidate.menu === wantMenu);
    const best = [...group].reverse().find((candidate) => candidate.inView) ?? group[group.length - 1];
    if (best) return { element: best.element, viaMenu: wantMenu };
  }
  return null;
}
