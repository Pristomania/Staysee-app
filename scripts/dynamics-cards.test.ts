/**
 * Every review of «Динамика», of a week and of a month, is a card of its own with its date, folded and unfolded by the
 * person (owner's request of 01.12.2026). The newest is unfolded.
 * Run: npx tsx scripts/dynamics-cards.test.ts
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import React from 'react';

import { ReviewCard } from '../src/components/ReviewCard';
import { renderWithTheme } from './lib/render-themed';

(globalThis as unknown as { React: typeof React }).React = React;
const card = (open: boolean) => renderWithTheme(React.createElement(ReviewCard, { title: 'Обзор от 30 ноября 2026 г.', open, onToggle: () => {} },
  React.createElement('p', null, 'ТЕКСТ ОБЗОРА')));
const source = (path: string) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');

describe('a review card', () => {
  it('shows its date folded, and hides the text', () => {
    const html = card(false);
    assert.match(html, /Обзор от 30 ноября 2026 г\./);
    assert.match(html, /aria-expanded="false"/);
    assert.doesNotMatch(html, /ТЕКСТ ОБЗОРА/);
  });

  it('unfolded shows the text under the date', () => {
    const html = card(true);
    assert.match(html, /aria-expanded="true"/);
    assert.match(html, /ТЕКСТ ОБЗОРА/);
  });
});

describe('the two lists', () => {
  const week = source('components/screens/ConversationDynamicsScreen.tsx');
  const month = source('components/MonthSummarySection.tsx');

  it('every weekly review is a card, the newest unfolded and, as before, without editing or deleting', () => {
    assert.match(week, /weeklies\.map\(\(entry, index\) => <WeeklyEntryCard/);
    assert.match(week, /defaultOpen=\{index === 0\}/);
    assert.match(week, /\{\.\.\.\(index > 0 \? \{\s*onSave:/);
    assert.match(week, /<ReviewCard title=\{formatWeeklyPeriod\(entry\)\}/);
  });

  it('every monthly review is a card with its date', () => {
    assert.match(month, /entries\.map\(renderEntry\)/);
    assert.match(month, /<ReviewCard title=\{`Обзор от \$\{dateOf\(entry\.created_at\)\}`\}/);
  });

  it('nothing is hidden in folders of years and months any more', () => {
    for (const text of [week, month]) assert.doesNotMatch(text, /DynamicsArchive|Предыдущие обзоры/);
    assert.equal(existsSync(new URL('../src/components/DynamicsArchive.tsx', import.meta.url)), false);
  });
});
