/**
 * The short walk through the real buttons at the first visit (owner, 04.12.2026): a button is lit, a few words say what it is for,
 * «Далее» goes on, «Закрыть» ends it for good. It is not a text page: the words are short, the buttons are the real ones, the steps
 * follow the plan, and «Отправить» is never explained.
 *
 * It is one walk that goes with the person from screen to screen (owner, 04.12.2026, after the first try): pressing the lit button
 * works as «Далее» and the walk follows to the next screen; «Далее» on a button that leads away presses it for the person and brings
 * them back afterwards. Three parts, because the walk starts in three places: the list of conversations («list»), a conversation
 * («chat») and the personal cabinet («cabinet»). Each part is shown once to an account on a device; «Закрыть» ends all of them. The
 * memory of the device is the only place that remembers it, so when that memory is closed or broken the tour is NOT shown (a walk that
 * comes back at every visit would be intrusive).
 *
 * After the owner's remarks of 06.12.2026 the walk never takes the person anywhere on its own at the start: the list part lights
 * the theme, the size, «Начать беседу» and the cabinet button, and stops there; the cabinet has a part of its own.
 */

export type TourPart = 'list' | 'chat' | 'cabinet';

/** The screens of the application that the walk visits (the names are those of the application). */
export type TourScreen = 'main' | 'profile' | 'chat' | 'conversation-notes' | 'conversation-dynamics';

/** The lit buttons. Each one has `data-tour="<target>"` on the real element (a test keeps the two in step). */
export const TOUR_TARGETS = [
  'theme', 'size', 'start', 'cabinet', 'cabinet-sections', 'cabinet-back',
  'dictation', 'listen', 'chat-menu', 'voice-choice', 'notes', 'notes-add', 'dynamics', 'dynamics-create',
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
  /** The words when the real button is a row of the «⋯» menu of a narrow screen: they name the menu, so the person knows where to look later. */
  menuText?: string;
  /** The button leads to another screen: pressing it works as «Далее», and «Далее» presses it for the person. */
  go?: boolean;
  /** «Далее» takes the person back to the screen they came from. */
  back?: boolean;
}

/** A part must stay short: at about six seconds a step it is well under a minute. */
export const TOUR_MAX_STEPS = 8;
export const TOUR_TEXT_MAX_CHARS = 64;

const STOP = {
  theme: { target: 'theme', screen: 'main', text: 'Тема: выберите, что приятнее глазу.' },
  size: { target: 'size', screen: 'main', text: 'Размер: сделайте всё крупнее или мельче.' },
  start: { target: 'start', screen: 'main', text: 'Начните здесь: нажмите «Начать беседу»' },
  cabinet: { target: 'cabinet', screen: 'main', text: 'Личный кабинет: тариф, записки, память, документы' },
  cabinetSections: { target: 'cabinet-sections', screen: 'profile', text: 'Здесь всё, что может понадобиться' },
  cabinetBack: { target: 'cabinet-back', screen: 'profile', text: 'Отсюда можно вернуться к беседам' },
  dictation: { target: 'dictation', screen: 'chat', text: 'Голос: говорите, а текст появится сам.' },
  listen: { target: 'listen', screen: 'chat', text: '«Слушать»: Стейси прочитает ответ вслух.' },
  chatMenu: { target: 'chat-menu', screen: 'chat', text: 'Здесь, в меню «⋯», нужные разделы беседы.' },
  voiceChoice: { target: 'voice-choice', screen: 'chat', text: 'Голос: выберите, как Стейси читает ответы.', menuText: 'В меню «⋯»: голос — как Стейси читает ответы.' },
  notes: { target: 'notes', screen: 'chat', text: 'Записки: ваши личные заметки. Нажмите.', menuText: 'В меню «⋯»: записки — ваши личные заметки. Нажмите.', go: true },
  notesAdd: { target: 'notes-add', screen: 'conversation-notes', text: 'Здесь вы записываете мысль.', back: true },
  dynamicsWeek: { target: 'dynamics', screen: 'chat', text: 'Динамика: что меняется за неделю. Нажмите.', menuText: 'В меню «⋯»: динамика — что меняется за неделю. Нажмите.', go: true },
  dynamicsMonth: { target: 'dynamics', screen: 'chat', text: 'Динамика: что меняется за неделю и за месяц. Нажмите.', menuText: 'В меню «⋯»: динамика — за неделю и за месяц. Нажмите.', go: true },
  dynamicsCreate: { target: 'dynamics-create', screen: 'conversation-dynamics', text: 'Здесь создаётся динамика недели.' },
} as const satisfies Record<string, TourStop>;

/** The targets that are rows of the «⋯» menu of a narrow screen: the walk opens the menu itself for them. */
export const MENU_TARGETS: ReadonlySet<TourTarget> = new Set<TourTarget>(['notes', 'dynamics', 'voice-choice']);

/**
 * On a narrow screen the sections of the conversation are rows of the «⋯» menu, which the walk opens by itself: the person would see
 * only an open menu and never learn which button holds it (owner, 06.12.2026). So the «⋯» button is lit first, right before the first
 * row of the menu. On a wide screen the buttons stand in the header and there is no «⋯» to light.
 */
export function withMenuStep(stops: readonly TourStop[], menuShown: boolean): TourStop[] {
  const first = menuShown ? stops.findIndex((stop) => stop.screen === 'chat' && MENU_TARGETS.has(stop.target)) : -1;
  return first < 0 ? [...stops] : [...stops.slice(0, first), STOP.chatMenu, ...stops.slice(first)];
}

/** The words of a step as the person sees them: a row of the «⋯» menu says where it is. */
export function tourText(stop: TourStop, inMenu: boolean): string {
  return inMenu && stop.menuText ? stop.menuText : stop.text;
}

/** The steps of one part for one plan, in the order of the walk: first what stays in the conversation, then what leads away. */
export function journeyFor(part: TourPart, access: TourAccess): TourStop[] {
  if (part === 'list') return [STOP.theme, STOP.size, STOP.start, STOP.cabinet];
  if (part === 'cabinet') return [STOP.cabinetSections, STOP.cabinetBack];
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
  /** The part of the personal cabinet (added 06.12.2026: an older stored state has no such key and shows it once). */
  cabinet: boolean;
}

export function tourStorageKey(userId: string): string {
  return `staysee-tour-v1:${userId}`;
}

const NOTHING_MORE: TourState = { list: true, chat: true, cabinet: true };

export function readTourState(store: TourStore, userId: string): TourState {
  try {
    const raw = store.getItem(tourStorageKey(userId));
    if (raw === null) return { list: false, chat: false, cabinet: false };
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return NOTHING_MORE;
    const value = parsed as Record<string, unknown>;
    return { list: value.list === true, chat: value.chat === true, cabinet: value.cabinet === true };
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

/** The part that begins on this screen, if the person has not seen it: the list begins on the list, the conversation on a conversation, the cabinet in the cabinet. */
export function partToStart(screen: string, state: TourState): TourPart | null {
  if (screen === 'main' && !state.list) return 'list';
  if (screen === 'chat' && !state.chat) return 'chat';
  if (screen === 'profile' && !state.cabinet) return 'cabinet';
  return null;
}

/**
 * The part to begin now, or null. A page that nobody looks at (the registration tab that stays behind when the link of the e-mail opens
 * in another one, a phone that dropped the page to the background) begins nothing: a part counts as seen from its start, so it would use
 * up the walk before the person is there to see it (owner, 06.12.2026: «куда делась обучалка»).
 */
export function canBeginPart(screen: string, state: TourState, pageShown: boolean): TourPart | null {
  return pageShown ? partToStart(screen, state) : null;
}

/**
 * The walk is over for a person who goes to a screen none of its steps is on (they pressed «Начать беседу» during the list walk, or went
 * to the cabinet by themselves): the part of the new screen can begin. A screen that any step of the walk is on keeps the walk, also
 * the one a step has just left: for a frame after «back» the screen is still the old one.
 */
export function walkLeftBehind(stops: readonly TourStop[], screen: string): boolean {
  return !stops.some((stop) => stop.screen === screen);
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
