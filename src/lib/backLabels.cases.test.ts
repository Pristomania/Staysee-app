/**
 * Run: npx tsx src/lib/backLabels.cases.test.ts
 * The words next to the back arrow tell where the arrow leads (owner, 06.12.2026). «Тарифы» can be opened from the cabinet, a conversation,
 * the list or a link: the label must be true for each, and «Назад» when the origin is not known.
 */
import { CABINET_BACK_TEXT, tariffsBackText } from './backLabels.ts';

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}
function same(actual: unknown, expected: unknown, msg: string): void {
  if (actual !== expected) throw new Error(`${msg}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}

same(CABINET_BACK_TEXT, 'К беседам', 'the cabinet arrow');
same(tariffsBackText('profile'), 'В личный кабинет', 'Tariffs opened from the cabinet');
same(tariffsBackText('chat'), 'К беседе', 'Tariffs opened from a conversation');
same(tariffsBackText('main'), 'К беседам', 'Tariffs opened from the list');
same(tariffsBackText(null), 'Назад', 'origin unknown (a page loaded anew)');
same(tariffsBackText('welcome'), 'Назад', 'any other origin');
assert(tariffsBackText('profile').length <= 20, 'short enough for a narrow header');

console.log('All backLabels cases passed.');
