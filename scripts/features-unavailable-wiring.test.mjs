// «Итоги месяца» and the weekly reflection when they cannot be made, and everything the plan does not have (owner, 03.12.2026):
// a trouble of the model is «not available now, it has not gone, come back in an hour» and saves nothing; a refusal by the plan is an
// offer with the button «Повысить» that takes to the tariffs.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

describe('the weekly reflection that cannot be made', () => {
  const diary = read('src/lib/progressDiary.ts');
  const saveAt = diary.indexOf('export async function saveWeeklyDynamics');
  const save = diary.slice(saveAt, diary.indexOf('/** @deprecated Use saveWeeklyDynamics */'));

  it('saves nothing and spends no pause when the model cannot be asked or the plan does not have it', () => {
    const notInPlan = save.indexOf("if (!ai.text && isWeeklyNotInPlan(ai.error)) return { ok: false, reason: 'not_in_plan' };");
    const unavailable = save.indexOf("if (!ai.text && isWeeklyUnavailable(ai.error)) return { ok: false, reason: 'unavailable' };");
    assert.ok(notInPlan > 0 && unavailable > 0, 'both refusals are answered');
    // Both come before the plain count of the week is built and before anything is inserted.
    assert.ok(notInPlan < save.indexOf('buildWeeklySnapshotForConversation'), 'before the plain count of the week');
    assert.ok(unavailable < save.indexOf(".from('progress_entries')"), 'before the insert');
  });

  it('shows a calm notice with the words of the owner, and the button «Повысить» only for the plan', () => {
    const screen = read('src/components/screens/ConversationDynamicsScreen.tsx');
    assert.match(screen, /result\.reason === 'unavailable'\) \{\n\s+setNotice\(\{ text: FEATURE_UNAVAILABLE_TEXT, upgrade: false \}\);/);
    assert.match(screen, /result\.reason === 'not_in_plan'\) \{\n\s+setNotice\(\{ text: NOT_IN_PLAN_TEXT, upgrade: true \}\);/);
    assert.match(screen, /\{notice\.upgrade && <div className="mt-3"><UpgradeButton \/><\/div>\}/);
    // The pause is read again only after the cooldown answer, never after a trouble.
    const unavailableAt = screen.indexOf("result.reason === 'unavailable'");
    const cooldownAt = screen.indexOf("result.reason === 'cooldown'");
    assert.ok(unavailableAt > 0 && unavailableAt < cooldownAt);
  });
});

describe('«Итоги месяца» that cannot be made', () => {
  it('a network trouble of the app is «unavailable», no session stays «refused»', () => {
    const client = read('src/lib/monthSummary.ts');
    assert.match(client, /if \(!token \|\| !url \|\| !anonKey\) return \{ state: 'refused' \};/);
    assert.match(client, /\} catch \{\n\s+return \{ state: 'unavailable' \};/);
  });

  it('a failed poll is not a failed work: the screen asks again on «unavailable» as on «refused»', () => {
    for (const file of ['src/components/MonthSummarySection.tsx', 'src/components/TrialReportCard.tsx']) {
      assert.match(read(file), /found\.state === 'running' \|\| found\.state === 'refused' \|\| found\.state === 'unavailable'/, file);
    }
  });

  it('the offer to go up carries the button «Повысить»', () => {
    const section = read('src/components/MonthSummarySection.tsx');
    assert.match(section, /import \{ UpgradeButton \} from '\.\/UpgradeButton';/);
    assert.match(section, /\{note\?\.upgrade && <div className="mt-3"><UpgradeButton \/><\/div>\}/);
  });
});

describe('everything closed by the plan', () => {
  it('the closed section has the button «Повысить», not only a badge', () => {
    const panels = read('src/components/LockedPanels.tsx');
    const section = panels.slice(panels.indexOf('export function LockedFeaturePanel'));
    assert.match(section, /<UpgradeButton \/>/);
    assert.doesNotMatch(section, /LockedBadge/);
  });

  it('the button takes to the tariffs and says «Повысить»; so does the notice over what the person pressed', () => {
    const button = read('src/components/UpgradeButton.tsx');
    assert.match(button, /navigateTo\('tariffs'\)/);
    assert.match(button, /\{UPGRADE_LABEL\}/);
    assert.match(read('src/lib/featureUnavailable.ts'), /export const UPGRADE_LABEL = 'Повысить';/);
    assert.match(read('src/lib/planCopy.ts'), /export const PAYWALL_GO = 'Повысить';/);
    assert.match(read('src/context/PaywallContext.tsx'), /\{PAYWALL_GO\}/);
  });
});
