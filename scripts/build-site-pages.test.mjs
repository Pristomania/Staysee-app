import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { buildAll } from "./build-site-pages.mjs";
import { PAGES, SELLER, TARIFFS, mdToHtml } from "./lib/site-pages.mjs";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8").split("\r\n").join("\n");
const pages = buildAll();

describe("markdown to the html the site shows", () => {
  it("makes headings, numbered anchors, bold text, lists and links", () => {
    const html = mdToHtml("# Title\n## Sub\n\n## 6. Возврат\n\n**6.1.** Текст с [ссылкой](https://example.com/x) и почтой a.b@example.com.\n\n- один\n- два\n");
    assert.match(html, /<h1>Title<\/h1>/);
    assert.match(html, /<h2 id="sec-6">6\. Возврат<\/h2>/);
    assert.match(html, /<strong>6\.1\.<\/strong>/);
    assert.match(html, /<a href="https:\/\/example\.com\/x">ссылкой<\/a>/);
    assert.match(html, /<a href="mailto:a\.b@example\.com">a\.b@example\.com<\/a>/);
    assert.match(html, /<ul><li>один<\/li><li>два<\/li><\/ul>/);
  });

  it("makes tables with a header, and keeps a hard line break", () => {
    const html = mdToHtml("| Поле | Значение |\n|---|---|\n| ИНН | 123 |\n\nстрока один  \nстрока два\n");
    assert.match(html, /<th>Поле<\/th><th>Значение<\/th>/);
    assert.match(html, /<td>ИНН<\/td><td>123<\/td>/);
    assert.match(html, /строка один<br>строка два/);
    assert.doesNotMatch(html, /\|---/);
  });

  it("escapes html in the text", () => {
    assert.match(mdToHtml("a < b & c > d"), /a &lt; b &amp; c &gt; d/);
  });

  it("leaves no markdown marks in the three legal pages", () => {
    for (const file of ["offer.html", "app-privacy.html", "consent.html"]) {
      const body = pages[file].split("<main")[1];
      assert.doesNotMatch(body, /\*\*/, `${file}: bold marks left`);
      assert.doesNotMatch(body, /\|\s*---/, `${file}: table marks left`);
    }
  });
});

describe("every page carries what a buyer and the payment service must see", () => {
  for (const { file } of PAGES) {
    it(`${file}: seller details, contact, the other documents, a canonical address`, () => {
      const html = pages[file];
      assert.ok(html.startsWith("<!doctype html>"), "a doctype, so the page does not open in quirks mode");
      assert.match(html, /<html lang="ru">/);
      assert.match(html, /name="viewport"/);
      assert.match(html, new RegExp(`<link rel="canonical" href="https://stayseeai\\.online/${file.replace(".", "\\.")}">`));
      assert.ok(html.includes(SELLER.inn) && html.includes(SELLER.ogrnip), "ИНН and ОГРНИП in the footer");
      assert.ok(html.includes(SELLER.email));
      assert.doesNotMatch(html, /лист[а-яё]*\s+ожидан|waitlist|href="\/privacy\.html"/i);
      for (const link of ["/pricing.html", "/offer.html", "/app-privacy.html", "/consent.html", "/contacts.html"]) {
        assert.ok(html.includes(`href="${link}"`), `${file} links to ${link}`);
      }
    });
  }

  it("the tariffs page states the price, the amount of messages and the terms", () => {
    const html = pages["pricing.html"];
    assert.match(html, /2(?:\s|&nbsp;)490/, "price 2 490");
    assert.match(html, /300 сообщений/);
    assert.match(html, /\/ 30 дней/);
    assert.match(html, /30 сообщений/);
    assert.match(html, /бета-тестирование[^<]*могут измениться/);
    assert.match(html, /Робокасса/);
    assert.match(html, /Возврат/);
    assert.match(html, /href="https:\/\/app\.stayseeai\.online\/"/, "the way into the app");
    assert.match(html, /href="\/offer\.html#sec-6"/);
    assert.ok(pages["offer.html"].includes('id="sec-6"'), "the refund section the tariffs page links to exists");
  });

  it("the tariffs page sells both paid plans and the two packs", () => {
    const html = pages["pricing.html"];
    assert.match(html, /data-plan="premium"/);
    assert.match(html, /4(?:\s|&nbsp;)900/);
    assert.match(html, /700 сообщений/);
    assert.match(html, /data-product="pack100"/);
    assert.match(html, /990(?:\s|&nbsp;)₽/);
    assert.match(html, /data-product="voice60"/);
    assert.match(html, /390(?:\s|&nbsp;)₽/);
    assert.match(html, /российского поставщика: 100 минут в месяц на тарифе «Стэйси тебя помнит» и 240 минут на тарифе «Стэйси тебя знает» \(вместе с «Слушать»\), одна запись до 5 минут/);
  });

  it("the tariffs page says what the owner decided on 30.11.2026", () => {
    const html = pages["pricing.html"].replace(/\u00a0|&nbsp;/g, " ");
    assert.doesNotMatch(html, /за 24 часа|в сутки/);
    assert.match(html, /С тарифа «Стэйси тебя помнит» можно перейти на тариф «Стэйси тебя знает»/);
    assert.match(html, /не более 3 диалоговых пар/);
    assert.doesNotMatch(html, /диалоговых сеансов|2000-122/);
    assert.match(html, /\+7 \(495\) 989-50-50/);
  });

  it("says that a paid plan is a subscription and how to stop it", () => {
    const html = pages["pricing.html"];
    assert.doesNotMatch(html, /автоматических списаний нет/);
    for (const id of ["basic", "premium"]) {
      assert.match(new RegExp(`<section class="plan[^"]*" data-plan="${id}">[^]*?</section>`).exec(html)?.[0] ?? "", /Формат: подписка, списание каждые 30 дней, отключить можно в любой момент/, id);
    }
    assert.match(html, /пока вы не отключите подписку в приложении или письмом/);
    assert.match(html, /Пакеты покупаются разово/);
    assert.match(html, /в том числе при каждом списании/);
    assert.match(html, /Неиспользованные сообщения тарифа не переносятся/);
  });

  it("shows the beta discount: the price after the beta crossed out and named so; no count of people, no dates", () => {
    const card = (id) => new RegExp(`<section class="plan[^"]*" data-plan="${id}">[^]*?</section>`).exec(pages["pricing.html"])?.[0].replace(/\u00a0|&nbsp;/g, " ") ?? "";
    for (const [id, now, after] of [["basic", "2 490", "3 550"], ["premium", "4 900", "6 990"]]) {
      assert.match(card(id), new RegExp(`<s class="old">${after} ₽</s> ${now} ₽`), id);
      assert.match(card(id), /−30% на время беты/, id);
      assert.match(card(id), new RegExp(`После беты: ${after} ₽`), id);
    }
    assert.doesNotMatch(card("free"), /<s |беты/);
    assert.doesNotMatch(pages["pricing.html"], /первых \d+|до \d{1,2} (декабря|января)|осталось \d+/i);
  });

  it("each card follows the owner's order: what it is for, what it can do, how much, the way to take it", () => {
    const card = (id) => new RegExp(`<section class="plan[^"]*" data-plan="${id}">[^]*?</section>`).exec(pages["pricing.html"])?.[0].replace(/\u00a0|&nbsp;/g, " ") ?? "";
    for (const [id, title, value, button] of [["free", "Знакомство", "Для знакомства", "Попробовать Стэйси"], ["basic", "Стэйси тебя помнит", "Для поддержки", "Выбрать тариф"], ["premium", "Стэйси тебя знает", "Для глубокого участия", "Выбрать Премиум"]]) {
      const html = card(id);
      const places = [title, value, '<li class="on">', button].map((part) => html.indexOf(part));
      assert.ok(places.every((place, i) => place >= 0 && (i === 0 || place > places[i - 1])), `${id}: ${places}`);
      const target = {free:'https://app.stayseeai.online/',basic:'https://app.stayseeai.online/?checkout=basic',premium:'https://app.stayseeai.online/?checkout=premium'}[id];
      assert.ok(html.includes(`href="${target}">${button}</a>`), `${id}: the paid button opens that product preview, free starts normally`);
    }
    assert.match(card("free"), /<li class="off">Приоритетный доступ<\/li>/);
    assert.match(card("basic"), /Включено:[^]*<li class="on">300 сообщений<\/li>[^]*<li class="off">Итоги месяца<\/li>/);
    assert.match(card("premium"), /<li class="on">240 минут на диктовку и прослушивание вместе<\/li>/);
    assert.match(pages["pricing.html"], /На тарифе «Стэйси тебя знает» минуты пакета тратятся и на диктовку, и на прослушивание ответов\./);
    assert.doesNotMatch(card("premium"), /<li class="off">/);
  });

  it("the authored pages use no long dash (the site's rule)", () => {
    for (const file of ["pricing.html", "contacts.html"]) {
      assert.doesNotMatch(pages[file].split("<main")[1].split("</main>")[0], /—|–/, file);
    }
  });

  it("no page promises something the offer does not say: auto-renewal", () => {
    // A subscription since 30.11.2026: both pages say it, and both say how to stop it.
    for (const file of ["pricing.html", "offer.html"]) {
      assert.match(pages[file], /списани[а-я]*[^<]*каждые 30|каждые 30 [^<]*списыва/, file);
      assert.match(pages[file], /отключите подписку|отключить подписку/, file);
    }
  });
});

describe("the site and the app agree on the numbers", () => {
  it("the tariffs match the limits the database enforces (migrations 085 and 117)", () => {
    const dir = new URL("../supabase/migrations/", import.meta.url);
    const read = (suffix) => readFileSync(new URL(readdirSync(dir).find((name) => name.endsWith(suffix)), dir), "utf8");
    const sql = read("_117_tariffs_2026_11.sql");
    for (const id of ["free", "basic"]) {
      const row = new RegExp(`SET period_request_limit = (\\d+),[^;]*WHERE tier = '${id}'`).exec(sql);
      assert.equal(Number(row?.[1]), TARIFFS[id].messages, `${id} messages`);
    }
    assert.equal(TARIFFS.basic.periodDays, 30, "the month plan renews after 30 days in the database");
    assert.match(read("_085_usage_limits.sql"), /interval\s+'30 days'/);
  });

  it("the free messages come back after the same number of months in the page, the offer and the database (migration 086)", () => {
    const dir = new URL("../supabase/migrations/", import.meta.url);
    const file = readdirSync(dir).find((name) => name.endsWith("_086_free_tariff_renewal.sql"));
    assert.ok(file, "migration 086 exists");
    const sql = readFileSync(new URL(file, dir), "utf8");
    const months = /SET renew_after_idle_months\s*=\s*(\d+)\s+WHERE tier\s*=\s*'free'/i.exec(sql);
    assert.equal(Number(months?.[1]), TARIFFS.free.renewMonths, "months in the database and on the page");
    assert.match(pages["pricing.html"], /бесплатные сообщения возвращаются через 3 месяца после вашего последнего сообщения/);
    assert.match(pages["pricing.html"], /следующие 30 сообщений становятся доступны через 3 месяца после последнего сообщения/);
    assert.match(pages["pricing.html"], /Знакомство/);
    assert.doesNotMatch(pages["pricing.html"], /один раз на учётную запись/, "the old one-time promise is gone");
    assert.match(pages["offer.html"], /возобновляются через 3 месяца после последнего сообщения Пользователя/);
  });

  it("the offer sends the person to the policy where it really is, on the site and in the app", () => {
    const clause = /<strong>11\.1\.<\/strong>[^]*?<\/p>/.exec(pages["offer.html"])?.[0] ?? "";
    assert.match(clause, /href="https:\/\/stayseeai\.online\/app-privacy\.html"/);
    for (const [file, html] of Object.entries(pages)) {
      assert.doesNotMatch(html, /staysee\.ru\/privacy/, `${file} points to a page that never existed`);
    }
  });

  it("the offer names the site and the app, in the first clause and in the requisites", () => {
    const html = pages["offer.html"];
    const clause11 = /<strong>1\.1\.<\/strong>[^]*?<\/p>/.exec(html)?.[0] ?? "";
    assert.match(clause11, /href="https:\/\/app\.stayseeai\.online">https:\/\/app\.stayseeai\.online<\/a>[^]*«Приложение»/, "the app address in 1.1");
    assert.match(clause11, /href="https:\/\/stayseeai\.online">https:\/\/stayseeai\.online<\/a>[^]*«Сайт»/, "the site address in 1.1");
    assert.match(html, /<td>Сайт<\/td><td><a href="https:\/\/stayseeai\.online">/);
    assert.match(html, /<td>Приложение<\/td><td><a href="https:\/\/app\.stayseeai\.online">/);
    assert.match(html, /href="https:\/\/stayseeai\.online\/pricing\.html"/, "5.1 names the tariff page");
  });
});

describe("the published pages are the committed ones", () => {
  it("are exactly what is in site-pages (run `npm run build:site` after changing docs/legal or the layout)", () => {
    for (const [file, html] of Object.entries(pages)) {
      assert.equal(read(`site-pages/${file}`), html, `site-pages/${file} is out of date`);
    }
  });
});

describe("the tariffs are named as on the cards (owner, 30.11.2026)", () => {
  it("no page keeps an old name", () => {
    for (const file of ["pricing.html", "offer.html", "app-privacy.html", "consent.html", "contacts.html"]) {
      const text = pages[file].split("<main")[1].split("</main>")[0];
      assert.doesNotMatch(text, /«Базов|«Премиум|>Базовый<|>Премиум<|>Бесплатный<|\| Бесплатный|тариф[а-я]* «Бесплатн|бесплатн(ому|ом) тариф|бесплатный тариф/, file);
    }
    assert.match(pages["offer.html"], /Стэйси тебя помнит/);
    assert.match(pages["offer.html"], /Стэйси тебя знает/);
    assert.match(pages["offer.html"], /Знакомство/);
  });
});

