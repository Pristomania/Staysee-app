import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildAll } from './build-site-pages.mjs';

describe('documents for the public storefront', () => {
  const pages = buildAll();

  it('offers the three plans and a separately priced message pack', () => {
    const html = pages['pricing.html'];
    assert.match(html, /data-plan="free"/);
    assert.match(html, /data-plan="basic"/);
    assert.match(html, /data-plan="premium"/);
    assert.match(html, /data-product="pack100"/);
    assert.match(html, /990/);
    assert.match(html, /100 сообщений/);
    assert.match(html, /12 месяцев/);
  });

  it('keeps the prices on the tariffs page, which the offer points to', () => {
    const offer = pages['offer.html'];
    assert.match(offer, /<table>/);
    assert.doesNotMatch(offer, /₽/);
    assert.match(offer, /href="https:\/\/stayseeai\.online\/pricing\.html"/);
    for (const price of [/2(?:\s|&nbsp;)*490/, /4(?:\s|&nbsp;)*900/, /990/, /390/]) assert.match(pages['pricing.html'], price);
    assert.doesNotMatch(offer, /\{\{[^}]+\}\}/);
  });

  it('links to the application policy without obsolete waitlist documents', () => {
    for (const html of Object.values(pages)) {
      assert.match(html, /href="https:\/\/app\.stayseeai\.online\/?"/);
      assert.match(html, /href="https:\/\/t\.me\/StaySee_AI"/);
      assert.doesNotMatch(html, /href="\/privacy\.html"|лист[а-яё]*\s+ожидан|waitlist/i);
      assert.match(html, /href="\/app-privacy\.html"/);
    }
  });

  it('keeps the wide tariff table readable inside a horizontal scroller on phones', () => {
    const offer = pages['offer.html'];
    assert.match(offer, /class="table-wrap table-wrap--wide"><table>/);
    assert.match(offer, /\.table-wrap--wide table\{min-width:680px\}/);
    assert.match(offer, /\.table-wrap\{[^}]*overflow-x:auto/);
  });
});
