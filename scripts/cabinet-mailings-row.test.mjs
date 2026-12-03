// The mailings in the cabinet look like every other row of the cabinet (owner's remark of 04.12.2026): the same colour, an icon, an arrow after
// the title, and the WHOLE row opens and closes (the old small «details» arrow was hard to press when it had to be closed).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

const mailings = readFileSync('src/components/marketing/EmailMarketingPreferences.tsx', 'utf8');
const profile = readFileSync('src/components/screens/ProfileScreen.tsx', 'utf8');
const row = readFileSync('src/components/CabinetRow.tsx', 'utf8');

describe('the mailings row of the cabinet', () => {
  it('is the same row as the others, not a separate native «details»', () => {
    assert.ok(mailings.includes('<CabinetRow'), 'uses the row of the cabinet');
    assert.ok(!/<details[\s>]/.test(mailings.replace(/<details className=\{`pl-7/g, '')), 'no native details around the whole block');
    assert.ok(/icon=\{Mail\}/.test(mailings), 'has an icon');
    assert.ok(/trailing="expand"/.test(mailings) && /expanded=\{open\}/.test(mailings), 'has the arrow that turns when open');
  });

  it('opens and closes by pressing anywhere on the row', () => {
    assert.ok(/onClick=\{\(\)=>setOpen\(/.test(mailings.replace(/\s+/g, '')) || /onClick=\{\(\) => setOpen\(/.test(mailings));
    assert.ok(/<button[\s\S]*?type="button"[\s\S]*?onClick=\{onClick\}/.test(row), 'the whole row is one button');
    assert.ok(/w-full/.test(row) && /py-3/.test(row), 'wide and tall enough to press');
  });

  it('shares the one row with the rest of the cabinet', () => {
    assert.ok(/import \{ CabinetRow \} from '\.\.\/CabinetRow'/.test(profile), 'the cabinet imports the row');
    assert.ok(!/function CabinetRow\(/.test(profile), 'and does not define a second copy');
  });
});
