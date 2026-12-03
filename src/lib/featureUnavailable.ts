/**
 * What the person is told when a thing that needs the model («Итоги месяца», the weekly reflection) cannot be made (owner, 03.12.2026).
 *
 * Two different causes, two different words:
 *  - the model or the road is in trouble: «not available now, it has not gone anywhere, come back in an hour»; nothing is saved and no
 *    pause is spent (the weekly reflection used to save a canned text of its own when the model did not answer);
 *  - the plan does not have it: an offer to go up, with the button «Повысить» that takes to the tariffs.
 */

export const FEATURE_UNAVAILABLE_TEXT =
  'Эта возможность сейчас недоступна: идут технические работы. Она никуда не делась, загляните, пожалуйста, через час.';

export const NOT_IN_PLAN_TEXT = 'Эта возможность открывается на тарифе выше.';

/** The button of every offer to go up: it takes to the tariffs. */
export const UPGRADE_LABEL = 'Повысить';

/** The errors of the weekly reflection (`error` of requestWeeklyReflection) that mean «the model cannot be asked now». */
export function isWeeklyUnavailable(error: string | null): boolean {
  if (!error) return false;
  return error === 'unavailable' || error === 'access_check_unavailable' || error === 'internal' || error === 'network' || /^http_5\d\d$/.test(error);
}

/** The errors of the weekly reflection that mean «the plan does not have it». */
export function isWeeklyNotInPlan(error: string | null): boolean {
  return error === 'not_in_plan' || error === 'http_403';
}
