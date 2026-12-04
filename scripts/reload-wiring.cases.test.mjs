// A reload of the app by itself (a new version, the button of a notice, a screen that broke) says «I am leaving» BEFORE it asks the browser
// (04.12.2026): the requests cut off by that reload came before the browser's own «pagehide», and three windows were reported as «no answer from the server»
// after every update of the site. One door for reloading, so no new call can forget it.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';

const root = new URL('../src/', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8').replace(/\r/g, '');
function sources(dir = '') {
  const out = [];
  for (const entry of readdirSync(new URL(dir, root), { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...sources(path));
    else if (/\.(ts|tsx)$/.test(entry.name) && !/\.test\.|\.cases\./.test(entry.name)) out.push(path.split(String.fromCharCode(92)).join('/'));
  }
  return out;
}

describe('reloading the page', () => {
  it('has one door: reloadPage() of the error reporter; nothing else calls location.reload()', () => {
    for (const file of sources()) {
      if (file === 'lib/clientErrorReporter.ts') continue;
      assert.doesNotMatch(read(file), /location\.reload\(\)/, `${file} reloads the page by itself`);
    }
    assert.match(read('lib/clientErrorReporter.ts'), /export function reloadPage\(\): void \{\n  leavingPage = true;\n  window\.location\.reload\(\);\n\}/);
  });

  it('is used by the update watcher (both ways), the notice, the broken screen and the loading screen', () => {
    assert.equal((read('lib/appUpdateWatcher.ts').match(/\breloadPage\(\);/g) ?? []).length, 2);
    for (const file of ['components/UpdateNotice.tsx', 'components/AppErrorBoundary.tsx', 'App.tsx']) {
      assert.match(read(file), /onClick=\{\(\) => reloadPage\(\)\}/, file);
      assert.match(read(file), /import \{[^}]*\breloadPage\b[^}]*\} from '[./]+\/lib\/clientErrorReporter'/, file);
    }
    assert.match(read('lib/appUpdateWatcher.ts'), /import \{ reloadPage \} from '\.\/clientErrorReporter';/);
  });

  it('also marks the page as leaving when the browser says it is about to (a pressed F5, a closed tab), and not only at the end', () => {
    assert.match(read('lib/clientErrorReporter.ts'), /window\.addEventListener\('beforeunload', \(\) => \{ leavingPage = true; \}\);/);
  });
});
