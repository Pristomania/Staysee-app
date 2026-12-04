// The Android app file reaches the site (04.12.2026): the deploy takes it from the release `android-latest` and writes a small description next to it;
// the site shows the button only when that description is there. A deploy must never fail, and a half-loaded file must never go out.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8').replace(/\r/g, '');

describe('the Android file on the site', () => {
  const deploy = read('.github/workflows/deploy.yml');
  const step = /- name: Take the Android app file\n([\s\S]*?)\n\n? {6}(?:#|- name:)/.exec(deploy);

  it('is taken from the release in the deploy that builds the site, before the files are sent', () => {
    assert.ok(step, 'the step exists');
    assert.ok(deploy.indexOf('Take the Android app file') < deploy.indexOf('- name: Upload the site'), 'before the upload');
    assert.ok(deploy.indexOf('Take the Android app file') > deploy.indexOf('  deploy:\n    needs:'), 'in the job that sends the site, not in the checks');
    assert.match(step[1], /gh release download android-latest/);
    assert.match(step[1], /dist\/downloads/);
    assert.match(step[1], /android\.json/);
  });

  it('never stops the deploy when there is no file yet, and never sends a file that does not match its release notes', () => {
    assert.match(step[1], /exit 0/, 'no release or no file: the site goes out without it');
    assert.match(step[1], /sha256sum/, 'the file is compared with the sum written in the release notes');
    assert.match(step[1], /rm -f dist\/downloads/, 'a file that does not match is removed, not sent');
  });

  it('is offered on the entrance and in the cabinet, only to an Android phone in a browser', () => {
    assert.match(read('src/components/screens/LoginScreen.tsx'), /<AndroidAppDownload variant="link" \/>/);
    assert.match(read('src/components/screens/ProfileScreen.tsx'), /<AndroidAppDownload variant="card" cardClass=\{card\} \/>/);
    const component = read('src/components/AndroidAppDownload.tsx');
    assert.match(component, /androidDownloadWanted\(/);
    assert.match(component, /loadAndroidInfo\(/);
    assert.match(component, /Скачать приложение для Android/);
    assert.match(component, /ANDROID_APK_PATH/);
  });
});
