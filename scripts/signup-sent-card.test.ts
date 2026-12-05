// The card «Проверьте почту» on the sign-in screen after registration (acceptance 05.12.2026): what the person reads.
import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ThemeProvider } from '../src/context/ThemeContext';

// The test runner builds JSX the classic way; the application's build does not need this line.
(globalThis as unknown as { React: typeof React }).React = React;
const { SignupSentCard } = await import('../src/components/auth/SignupSentCard');

function render(notice: { email: string; delay: string }): string {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: () => null, setItem: () => {}, removeItem: () => {} } });
  try {
    return renderToStaticMarkup(React.createElement(ThemeProvider, null, React.createElement(SignupSentCard, { notice })));
  } finally {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  }
}

test('a letter that went out: a clear title, the address, the next step and the «Спам» hint', () => {
  const html = render({ email: 'person@example.invalid', delay: '' });
  assert.match(html, /<section[^>]*role="status"[^>]*data-signup-sent/);
  assert.match(html, /<h1[^>]*tabindex="-1"[^>]*>Проверьте почту<\/h1>/);
  assert.match(html, /Мы отправили письмо на person@example\.invalid\./);
  assert.match(html, /нажмите «Подтвердить почту»\. Потом войдите здесь: адрес уже подставлен, останется ввести пароль\./);
  assert.match(html, /Письма нет\? Загляните в папку «Спам»\./);
});

test('a delayed letter says when it comes instead of sending the person to «Спам»', () => {
  const delay = 'Сейчас писем много. Письмо придёт с задержкой — примерно через 45 минут. Повторять запрос не нужно — оно придёт само.';
  const html = render({ email: 'person@example.invalid', delay });
  assert.match(html, /<h1[^>]*>Проверьте почту<\/h1>/, 'the same clear title');
  assert.match(html, /Письмо для подтверждения отправим на person@example\.invalid\./);
  assert.ok(html.includes(delay), 'the sentence about the delay is on the card');
  assert.doesNotMatch(html, /Спам/);
  assert.doesNotMatch(html, /Мы отправили письмо/);
});

test('the address is shown as text, never as markup', () => {
  const html = render({ email: 'a&b@example.invalid', delay: '' });
  assert.ok(html.includes('a&amp;b@example.invalid'));
  assert.ok(!html.includes('a&b@example.invalid'));
});
