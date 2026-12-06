// The consent checkbox of the registration (owner, 06.12.2026): the words about the psychological state are already in the document of
// the consent itself, so the checkbox does not repeat them. The document and the policy are not changed.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const register = readFileSync(new URL('../src/components/screens/RegisterScreen.tsx', import.meta.url), 'utf8').replace(/\r/g, '');

test('the checkbox does not repeat the words about the psychological state', () => {
  assert.doesNotMatch(register, /психологическом состоянии/);
  assert.doesNotMatch(register, /которые я могу сообщить в беседах/);
});

test('the checkbox still gives the consent to the processing of personal data, with the link to the document, and ends with a full stop', () => {
  assert.match(register, /document="consent"/);
  assert.match(register, /согласие на обработку персональных данных\s*<\/PublicDocumentLink>\s*\.\s*<\/span>/);
});
