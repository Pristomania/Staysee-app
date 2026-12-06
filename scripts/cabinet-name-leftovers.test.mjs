// The cabinet is called «Личный кабинет» (owner, 06.12.2026: «Контекст» was not understood). No text a person reads may still send them to
// a section called «Контекст»: the offer to set a code on the first entry did (found by the owner's walk-through on a phone).
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const root = fileURLToPath(new URL('../src', import.meta.url));
const files = [];
(function walk(dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) { if (name !== 'content') walk(path); continue; }
    if (/\.(ts|tsx)$/.test(name) && !/\.(test|cases\.test)\./.test(name)) files.push(path);
  }
})(root);

test('no text on a screen sends the person to a section called «Контекст»', () => {
  const found = [];
  for (const file of files) {
    readFileSync(file, 'utf8').replace(/\r/g, '').split('\n').forEach((line, index) => {
      if (/^\s*(\/\/|\*|\/\*)/.test(line)) return; // comments are for the maker
      if (/Контекст/.test(line)) found.push(`${file.slice(root.length + 1)}:${index + 1}`);
    });
  }
  assert.deepEqual(found, [], `these lines still say «Контекст»: ${found.join(', ')}`);
});

test('the offer to set a code says where to find the code later: the personal cabinet', () => {
  const gate = readFileSync(join(root, 'components/appLock/AppLockGate.tsx'), 'utf8');
  assert.match(gate, /можно в разделе «Личный кабинет»/);
});
