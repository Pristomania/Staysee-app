// The choice of the voice of «Слушать» (03.12.2026) as the whole app wires it: the list, the samples kept with the app, the screen and the plan.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { describe, it } from 'node:test';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8').replace(/\r/g, '');
const idsOf = (source) => [...source.matchAll(/id: '([a-z_]+)'/g)].map((match) => match[1]);

describe('the choice of the voice', () => {
  const ids = idsOf(read('src/lib/voiceCatalog.ts'));

  it('offers five voices, with at least two male ones', () => {
    assert.equal(ids.length, 5);
    assert.ok((read('src/lib/voiceCatalog.ts').match(/sex: 'm'/g) ?? []).length >= 2);
  });

  it('keeps a sample of every voice with the app, small enough for a phone', () => {
    for (const id of ids) {
      const file = new URL(`../public/voice-samples/${id}.mp3`, import.meta.url);
      assert.ok(existsSync(file), `no sample for ${id}`);
      const size = statSync(file).size;
      assert.ok(size > 10_000 && size < 200_000, `${id}: ${size} bytes`);
    }
  });

  it('shows the panel in the cabinet under the counter of messages', () => {
    const profile = read('src/components/screens/ProfileScreen.tsx');
    assert.match(profile, /import \{ VoiceChoicePanel \} from '\.\.\/VoiceChoicePanel';/);
    assert.match(profile, /<VoiceChoicePanel userId=\{user\?\.id \?\? null\} \/>/);
    assert.ok(profile.indexOf('<VoiceMinutesLine') < profile.indexOf('<VoiceChoicePanel'), 'the panel goes after the counter');
  });

  it('offers the plans that cannot choose to go up, through the common locked panel', () => {
    const panel = read('src/components/VoiceChoicePanel.tsx');
    assert.match(panel, /LockedFeaturePanel/);
    assert.match(panel, /view\.kind === 'hidden'\) return null/);
  });

  it('gives the choice to the premium plan only, in the app and on the server', () => {
    for (const file of ['src/lib/plans.ts', 'supabase/functions/_shared/plans.ts']) {
      const plans = read(file);
      assert.match(plans, /voiceChoice/, file);
      const premium = plans.slice(plans.indexOf("premium:"), plans.length);
      assert.match(premium, /voiceChoice: true/, `${file}: premium`);
      const before = plans.slice(0, plans.indexOf("premium:"));
      assert.doesNotMatch(before.slice(before.indexOf('features: {')), /voiceChoice: true/, `${file}: free and basic`);
    }
  });
});
