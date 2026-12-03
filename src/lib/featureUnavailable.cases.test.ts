/**
 * What the person is told when «Итоги месяца» or the weekly reflection cannot be made (03.12.2026): a trouble of the model is «not available
 * now, it is not gone, come back in an hour» and nothing is saved; a refusal by the plan is an offer to go up with a button «Повысить».
 * Run: npx tsx src/lib/featureUnavailable.cases.test.ts
 */
import { FEATURE_UNAVAILABLE_TEXT, NOT_IN_PLAN_TEXT, UPGRADE_LABEL, isWeeklyNotInPlan, isWeeklyUnavailable } from './featureUnavailable';

// No Node types in the app's check: the helper this case needs.
function assert(condition: unknown, message = 'assertion failed'): asserts condition {
  if (!condition) throw new Error(message);
}

// The words of the owner: not available now; it has not gone anywhere; when to come back (an hour).
assert(/недоступна/.test(FEATURE_UNAVAILABLE_TEXT), 'says it is not available');
assert(/никуда не делась/.test(FEATURE_UNAVAILABLE_TEXT), 'says it has not gone');
assert(/через час/.test(FEATURE_UNAVAILABLE_TEXT), 'says when to come back');
assert(UPGRADE_LABEL === 'Повысить', 'the button of the offer');
assert(/тарифе выше/.test(NOT_IN_PLAN_TEXT) && !/недоступна/.test(NOT_IN_PLAN_TEXT), 'the plan text is an offer, not a failure');

// The errors of the weekly reflection: a trouble of the model or of the road is «unavailable»; a refusal by the plan is «not in plan»;
// the limits and the empty answer are neither (they keep what they did).
for (const error of ['unavailable', 'access_check_unavailable', 'internal', 'network', 'http_500', 'http_502', 'http_503']) {
  assert(isWeeklyUnavailable(error), `${error} is unavailable`);
  assert(!isWeeklyNotInPlan(error), `${error} is not a refusal by the plan`);
}
for (const error of ['not_in_plan', 'http_403']) {
  assert(isWeeklyNotInPlan(error), `${error} is a refusal by the plan`);
  assert(!isWeeklyUnavailable(error), `${error} is not unavailable`);
}
for (const error of [null, '', 'no_session', 'empty_response', 'rate_limit', 'http_429', 'http_404', 'conversation_not_found']) {
  assert(!isWeeklyUnavailable(error) && !isWeeklyNotInPlan(error), `${String(error)} is neither`);
}

console.log('featureUnavailable.cases.test.ts — all passed');
