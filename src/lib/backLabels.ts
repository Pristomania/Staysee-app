/**
 * The words next to the back arrow tell where the arrow leads (owner, 06.12.2026: «стрелка возврата должна быть понятная»).
 * The words are visible, not only an `aria-label`.
 */

/** In the cabinet the arrow leads back to the conversations (the list, or the conversation the person came from). */
export const CABINET_BACK_TEXT = 'К беседам';

/**
 * «Тарифы» is opened from the cabinet, from a conversation (an offer), from the list, or by a link: the label is true for each of them.
 * Where the person came from is not known after a page is loaded anew; the arrow then says «Назад».
 */
export function tariffsBackText(cameFrom: string | null): string {
  if (cameFrom === 'profile') return 'В личный кабинет';
  if (cameFrom === 'chat') return 'К беседе';
  if (cameFrom === 'main') return 'К беседам';
  return 'Назад';
}
