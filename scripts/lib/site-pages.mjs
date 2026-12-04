// Pages for the public site (https://stayseeai.online): tariffs, the offer, the app's privacy policy, the consent and
// the contacts. The application is at app.stayseeai.online; the public storefront remains here.
// The legal pages are rendered from the same documents the app shows (docs/legal), so the two never drift apart.
// The look copies the site's existing document page (privacy.html). Authored copy follows the site's rule: no long dash.

import { PLANS, PACK, VOICE_PACK, DICTATED_CHARS_LIMIT, voiceInputFor } from '../../supabase/functions/_shared/plans.ts';
import { planCard, VOLUME_TITLE } from '../../supabase/functions/_shared/planCards.ts';

export const SITE_URL = "https://stayseeai.online";
export const APP_URL = "https://app.stayseeai.online/";

export const SELLER = {
  name: "Индивидуальный предприниматель Успенская Анастасия Сергеевна",
  short: "ИП Успенская Анастасия Сергеевна",
  inn: "332709365323",
  ogrnip: "321332800043821",
  email: "Staysee_ai@mail.ru",
  telegram: 'https://t.me/StaySee_AI',
  vk: 'https://vk.com/staysee_ai',
};

/** The same facts as the app's plans table (src/lib/plans.ts) and the limits migrations 085 to 087; plans.cases.test.ts compares them. */
export const TARIFFS = Object.fromEntries(Object.entries(PLANS).map(([id, plan]) => [id, {
  label: plan.label,
  priceRub: plan.priceRub,
  priceAfterBetaRub: plan.priceAfterBetaRub,
  periodDays: plan.periodDays,
  messages: plan.messages,
  renewMonths: plan.renewAfterIdleMonths,
  conversations: plan.maxConversations,
  typedChars: plan.typedCharsLimit,
  files: plan.filesPerPeriod,
  pictures: plan.picturesPerPeriod,
  voiceMinutes: plan.voiceMinutes,
  features: { ...plan.features, voiceInput: voiceInputFor(id) !== 'none' },
}]));

export const PAGES = [
  { file: "referral-rules.html", title: "Правила реферальной программы", nav: null },
  { file: "pricing.html", title: "Тарифы", nav: "Тарифы" },
  { file: "offer.html", title: "Договор-оферта", nav: "Договор-оферта" },
  { file: "app-privacy.html", title: "Политика обработки персональных данных приложения", nav: null },
  { file: "consent.html", title: "Согласие на обработку персональных данных", nav: null },
  { file: "contacts.html", title: "Контакты и реквизиты", nav: "Контакты" },
];

const esc = (text) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
/** "1 месяц", "3 месяца", "6 месяцев". */
const formatMonths = (count) => {
  const last = count % 10;
  const word = count % 100 >= 11 && count % 100 <= 14 ? "месяцев" : last === 1 ? "месяц" : last >= 2 && last <= 4 ? "месяца" : "месяцев";
  return `${count} ${word}`;
};
const formatRub = (value) => String(value).replace(/\B(?=(\d{3})+(?!\d))/g, " ");

// ── Markdown (the subset docs/legal uses) to HTML ───────────────────────────────────────────────────────────

function inline(text) {
  const kept = [];
  const keep = (html) => `\u0000${kept.push(html) - 1}\u0000`;
  let s = esc(text);
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label, url) => keep(`<a href="${url}">${label}</a>`));
  s = s.replace(/https?:\/\/[^\s<)]*[^\s<).,;:!?*]/g, (url) => keep(`<a href="${url}">${url}</a>`));
  s = s.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, (mail) => keep(`<a href="mailto:${mail}">${mail}</a>`));
  s = s.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
  s = s.replace(/(^|[\s(])\*([^*\n]+?)\*(?=[\s).,;:]|$)/g, "$1<em>$2</em>");
  return s.replace(/\u0000(\d+)\u0000/g, (_, index) => kept[Number(index)]);
}

/** Markdown to HTML. A numbered heading ("## 6. Возврат") gets id="sec-6", so another page can link to it. */
export function mdToHtml(md) {
  const lines = md.replace(/^﻿/, "").split(/\r?\n/);
  const out = [];
  const usedIds = new Set();
  let paragraph = [];
  let index = 0;

  const flushParagraph = () => {
    if (paragraph.length === 0) return;
    const html = paragraph
      .map((line, position) => {
        const last = position === paragraph.length - 1;
        return inline(line.trimEnd()) + (last ? "" : /\s{2,}$/.test(line) ? "<br>" : " ");
      })
      .join("");
    out.push(`<p>${html}</p>`);
    paragraph = [];
  };

  while (index < lines.length) {
    const line = lines[index];

    if (line.trim() === "") {
      flushParagraph();
      index += 1;
      continue;
    }

    const heading = /^(#{1,4})\s+(.*)$/.exec(line);
    if (heading) {
      flushParagraph();
      const level = heading[1].length;
      const text = heading[2].trim();
      const number = /^(\d+)\.\s/.exec(text)?.[1];
      const id = number && !usedIds.has(number) ? ` id="sec-${number}"` : "";
      if (number) usedIds.add(number);
      out.push(`<h${level}${id}>${inline(text)}</h${level}>`);
      index += 1;
      continue;
    }

    if (/^\s*-{3,}\s*$/.test(line)) {
      flushParagraph();
      out.push("<hr>");
      index += 1;
      continue;
    }

    if (/^\s*\|/.test(line)) {
      flushParagraph();
      const rows = [];
      while (index < lines.length && /^\s*\|/.test(lines[index])) {
        rows.push(lines[index].trim().replace(/^\||\|$/g, "").split("|").map((cell) => cell.trim()));
        index += 1;
      }
      const hasHeader = rows.length > 1 && rows[1].every((cell) => /^:?-{2,}:?$/.test(cell));
      const head = hasHeader ? rows[0] : null;
      const body = hasHeader ? rows.slice(2) : rows;
      const cells = (row, tag) => row.map((cell) => `<${tag}>${inline(cell)}</${tag}>`).join("");
      out.push(
        `<div class="table-wrap${rows.some(row => row.length > 3) ? ' table-wrap--wide' : ''}"><table>${head ? `<thead><tr>${cells(head, "th")}</tr></thead>` : ""}<tbody>${body
          .map((row) => `<tr>${cells(row, "td")}</tr>`)
          .join("")}</tbody></table></div>`,
      );
      continue;
    }

    if (/^\s*[-*]\s+/.test(line)) {
      flushParagraph();
      const items = [];
      while (index < lines.length && /^\s*[-*]\s+/.test(lines[index])) {
        items.push(lines[index].replace(/^\s*[-*]\s+/, ""));
        index += 1;
      }
      out.push(`<ul>${items.map((item) => `<li>${inline(item)}</li>`).join("")}</ul>`);
      continue;
    }

    paragraph.push(line);
    index += 1;
  }
  flushParagraph();
  return out.join("\n    ");
}

// ── Layout ───────────────────────────────────────────────────────────────────────────────────────────────────

const CSS = `
    :root{--bg:#0e1117;--panel:#161c27;--gold:#c9a96e;--light:#ece9e3;--text:#bec4cd;--muted:#8994a3;--line:rgba(42,53,69,.82)}
    *{box-sizing:border-box}
    html{scroll-behavior:smooth}
    body{margin:0;background:var(--bg);color:var(--text);font:400 16px/1.65 "Segoe UI Variable Text","Segoe UI",Arial,sans-serif;-webkit-font-smoothing:antialiased}
    a{color:var(--gold);text-underline-offset:3px}
    .shell{width:calc(100% - 40px);max-width:780px;margin:auto}
    header{padding:26px 0;border-bottom:1px solid var(--line)}
    header .shell{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px 24px}
    .brand{color:var(--light);font-size:10px;letter-spacing:.26em;text-decoration:none;text-transform:uppercase}
    .nav{display:flex;flex-wrap:wrap;gap:6px 22px}
    .nav a{color:var(--muted);font-size:13px;text-decoration:none}
    .nav a:hover,.nav a[aria-current]{color:var(--gold)}
    main{padding:72px 0 90px}
    .eyebrow{margin:0 0 16px;color:var(--gold);font-size:10px;font-weight:650;letter-spacing:.2em;text-transform:uppercase}
    h1,h2,h3{color:var(--light);font-family:"Segoe UI Variable Display","Segoe UI",Arial,sans-serif;font-weight:350;letter-spacing:-.03em}
    h1{max-width:700px;margin:0 0 22px;font-size:clamp(34px,6vw,56px);line-height:1.06}
    h2{margin:42px 0 12px;font-size:25px;line-height:1.2}
    h3{margin:30px 0 10px;font-size:19px;line-height:1.25}
    p,li{color:var(--text)}
    strong{color:var(--light);font-weight:600}
    .lead{font-size:18px;color:#cbd0d7}
    .note{margin:30px 0;padding:20px;border:1px solid var(--line);border-radius:18px;background:var(--panel);color:var(--muted)}
    ul,ol{padding-left:22px}
    li{margin:6px 0}
    hr{margin:34px 0;border:0;border-top:1px solid var(--line)}
    .table-wrap{margin:22px 0;overflow-x:auto}
    .table-wrap--wide table{min-width:680px}
    table{width:100%;border-collapse:collapse;font-size:15px}
    th,td{padding:11px 14px 11px 0;border-bottom:1px solid var(--line);text-align:left;vertical-align:top}
    th{color:var(--gold);font-size:11px;font-weight:600;letter-spacing:.1em;text-transform:uppercase}
    .details{display:grid;grid-template-columns:180px 1fr;margin:28px 0;border-top:1px solid var(--line)}
    .details div{padding:14px 0;border-bottom:1px solid var(--line)}
    .details div:nth-child(odd){color:var(--gold);font-size:11px;letter-spacing:.1em;text-transform:uppercase}
    .plans{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px;margin:34px 0 26px}
    .plan{margin:0;padding:26px 24px 20px;border:1px solid var(--line);border-radius:20px;background:var(--panel)}
    .plan--main{border-color:rgba(201,169,110,.55)}
    .plan-name{margin:0 0 6px;color:var(--gold);font-size:11px;font-weight:650;letter-spacing:.18em;text-transform:uppercase}
    .price{margin:0 0 14px;color:var(--light);font:350 32px/1.1 "Segoe UI Variable Display","Segoe UI",Arial,sans-serif;letter-spacing:-.03em}
    .price span{color:var(--muted);font-size:15px;letter-spacing:0}
    .plan ul{margin:0;padding-left:20px}
    .plan .rows{list-style:none;margin:0;padding:0}
    .rows li{display:flex;gap:10px;margin:9px 0;font-size:15px;line-height:1.45}
    .rows li::before{flex:none;width:14px;color:var(--gold)}
    .rows .on::before{content:"✓"}
    .rows .off{color:var(--muted);opacity:.7}
    .rows .off::before{content:"";width:14px;height:14px;margin-top:3px;background:currentColor;mask:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cg fill='none' stroke='black' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Crect x='3' y='11' width='18' height='11' rx='2'/%3E%3Cpath d='M7 11V7a5 5 0 0 1 10 0v4'/%3E%3C/g%3E%3C/svg%3E") center/contain no-repeat;color:var(--muted)}
    .plan-note{margin:16px 0 0;color:var(--muted);font-size:13px;line-height:1.5}
    .btn{display:inline-block;padding:14px 26px;border:1px solid rgba(201,169,110,.55);border-radius:999px;color:var(--gold);font-size:15px;text-decoration:none;transition:background .2s}
    .btn:hover{background:rgba(201,169,110,.1)}
    footer{padding:34px 0 40px;border-top:1px solid var(--line);color:#788493;font-size:13px;line-height:1.6}
    footer .cols{display:grid;grid-template-columns:1fr 1fr;gap:30px}
    footer p{margin:0 0 4px;color:#788493}
    footer .foot-title{margin-bottom:10px;color:var(--gold);font-size:10px;font-weight:650;letter-spacing:.18em;text-transform:uppercase}
    footer a{display:block;margin:3px 0;color:#9aa5b3;text-decoration:none}
    footer a:hover{color:var(--gold)}
    footer .fine{margin-top:26px;font-size:11px}
    @media(max-width:640px){
      .shell *{overflow-wrap:anywhere}
      main{padding-top:52px}
      .details,.plans,footer .cols{grid-template-columns:1fr}
      .details div:nth-child(odd){padding-bottom:0;border-bottom:0}
    }`;

function layout({ file, title, description, eyebrow, body }) {
  const nav = PAGES.filter((page) => page.nav)
    .map((page) => `<a href="/${page.file}"${page.file === file ? ' aria-current="page"' : ""}>${page.nav}</a>`)
    .join("");
  return `<!doctype html>
<html lang="ru">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="description" content="${esc(description)}">
  <meta name="robots" content="index,follow">
  <meta name="theme-color" content="#0e1117">
  <link rel="icon" href="/favicon.ico" sizes="any">
  <link rel="icon" href="/assets/favicon.svg" type="image/svg+xml">
  <link rel="icon" href="/assets/favicon-48.png" type="image/png" sizes="48x48">
  <link rel="apple-touch-icon" href="/assets/apple-touch-icon.png" sizes="180x180">
  <link rel="canonical" href="${SITE_URL}/${file}">
  <title>${esc(title)} · StaySee AI</title>
  <style>${CSS}
  </style>
</head>
<body>
  <header><div class="shell"><a class="brand" href="/">StaySee AI</a><nav class="nav" aria-label="Разделы">${nav}</nav></div></header>
  <main class="shell">
    <p class="eyebrow">${esc(eyebrow)}</p>
    ${body}
  </main>
  <footer>
    <div class="shell">
      <div class="cols">
        <div>
          <p class="foot-title">Документы</p>
          <a href="/pricing.html">Тарифы</a>
          <a href="/offer.html">Договор-оферта</a>
          <a href="/app-privacy.html">Политика обработки персональных данных приложения</a>
          <a href="/consent.html">Согласие на обработку персональных данных</a>
          <a href="/referral-rules.html">Правила реферальной программы</a>
          <a href="/contacts.html">Контакты и реквизиты</a>
        </div>
        <div>
          <p class="foot-title">Продавец</p>
          <p>${esc(SELLER.short)}</p>
          <p>ИНН ${SELLER.inn} · ОГРНИП ${SELLER.ogrnip}</p>
          <p><a href="mailto:${SELLER.email}">${SELLER.email}</a></p>
          <p><a href="${SELLER.vk}">ВКонтакте @staysee_ai</a></p>
          <p><a href="${SELLER.telegram}">Telegram @StaySee_AI</a></p>
        </div>
      </div>
      <p class="fine">StaySee AI · Оплата принимается через платёжный сервис Робокасса · Для лиц старше 18 лет</p>
    </div>
  </footer>
</body>
</html>
`;
}

// ── Authored pages ──────────────────────────────────────────────────────────────────────────────────────────────

const plural = (n, one, few, many) => {
  const last = n % 10;
  if (n % 100 >= 11 && n % 100 <= 14) return many;
  if (last === 1) return one;
  return last >= 2 && last <= 4 ? few : many;
};

/** One card, in the owner's order: what it is for, what it can do, how much of it, the way to take it. */
function planSection(plan, id) {
  const content = planCard(id);
  // The beta discount: the price after the beta stands crossed out and is named under the price of today.
  const after = plan.priceAfterBetaRub;
  const crossed = after ? `<s class="old">${formatRub(after)}&nbsp;₽</s> ` : "";
  const badge = after ? `<p class="deal">−${Math.round((1 - plan.priceRub / after) * 100)}% на время беты</p>` : "";
  const later = after ? `\n        <p class="after">После беты: ${formatRub(after)}&nbsp;₽</p>` : "";
  const price = plan.priceRub ? `${crossed}${formatRub(plan.priceRub)}&nbsp;₽ <span>/ ${plan.periodDays} дней</span>` : "0&nbsp;₽";
  const list = (items, mark) => items.length
    ? `\n        <ul class="rows">\n          ${items.map((text) => `<li class="${mark}">${text}</li>`).join("\n          ")}\n        </ul>`
    : "";
  const volume = content.volume.length ? `\n        <p class="included">${VOLUME_TITLE}</p>${list(content.volume, "on")}` : "";
  return `<section class="plan${id === "basic" ? " plan--main" : ""}" data-plan="${id}">
        <p class="plan-name">${content.title}</p>
        ${badge}
        <p class="price">${price}</p>${later}
        <p class="value">${content.value}</p>${list(content.features, "on")}${volume}${list(content.excluded, "off")}
        <p class="take"><a class="btn" href="${id === 'free' ? APP_URL : APP_URL + '?checkout=' + id}">${content.button}</a></p>${content.footnote ? `\n        <p class="plan-note">${content.footnote}</p>` : ""}
      </section>`;
}

function pricingBody() {
  const { free, basic, premium } = TARIFFS;
  return `<h1>Тарифы StaySee AI</h1>
    <p class="lead">StaySee AI - приложение для спокойного разговора с ИИ-собеседником Стэйси. Объём тарифа измеряется в сообщениях: одно ваше сообщение вместе с ответом Стэйси считается за одно.</p>

    <style>
      .deal{display:inline-block;margin:4px 0 12px;padding:5px 12px;border-radius:999px;background:linear-gradient(135deg,#e6cd95,#c9a96e);color:#16120a;font-size:12px;font-weight:700;letter-spacing:.04em;box-shadow:0 6px 18px rgba(201,169,110,.28)}
      .price .old{display:block;margin-bottom:2px;color:var(--muted);font-size:19px;letter-spacing:0;text-decoration:line-through;text-decoration-color:var(--gold);text-decoration-thickness:2px}
      .after{margin:-8px 0 14px;color:var(--muted);font-size:13px}
      .plan{display:flex;flex-direction:column}
      .deal{align-self:flex-start}
      .plan-name{min-height:2.7em;color:var(--light);font-size:17px;font-weight:600;letter-spacing:0;text-transform:none}
      .value{margin:0 0 6px;color:var(--gold);font-size:14px;font-weight:600}
      .included{margin:14px 0 0;color:var(--light);font-size:14px}
      /* Unavailable features use the same quiet lock as the app. */
      .take{margin:auto 0 0;padding-top:18px;text-align:center}
      .take .btn{display:block;padding:12px 14px}
      @media(min-width:641px){.plans{grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}.plan{padding:24px 18px 20px}}
      @media(max-width:640px){.plan-name{min-height:0}}
    </style>
    <div class="plans">
      ${planSection(free, "free")}
      ${planSection(basic, "basic")}
      ${planSection(premium, "premium")}
    </div>
    <section class="note" data-product="pack100">
      <h2>Дополнительные ${PACK.messages} сообщений</h2>
      <p class="price">${formatRub(PACK.priceRub)} ₽</p>
      <p>${PACK.messages} сообщений действуют ${PACK.validMonths} месяцев с покупки и расходуются после включённых сообщений тарифа. Пакет подходит и к тарифу «${free.label}», не меняет тариф или его срок и не открывает дополнительные функции.</p>
      <p>После первой покупки тарифа или пакета бесплатные сообщения больше не возобновляются. При первой покупке только пакета первоначальный пробный остаток сохраняется; при покупке тарифа он завершается.</p>
    </section>
    <section class="note" data-product="voice60">
      <h2>Дополнительные ${VOICE_PACK.seconds / 60} минут голоса</h2>
      <p class="price">${formatRub(VOICE_PACK.priceRub)} ₽</p>
      <p>Минуты действуют ${VOICE_PACK.validMonths} месяцев с покупки и расходуются после минут тарифа. Пакет работает на платном тарифе, не меняет тариф или его срок. На тарифе «${premium.label}» минуты пакета тратятся и на диктовку, и на прослушивание ответов.</p>
    </section>
    <p><a class="btn" href="${APP_URL}">Открыть приложение</a></p>

    <h2>Как это работает</h2>
    <ol>
      <li>Создайте учётную запись в приложении по адресу электронной почты и подтвердите её по ссылке из письма.</li>
      <li>Используйте ${free.messages} бесплатных сообщений. Платить для этого не нужно.</li>
      <li>Когда сообщения закончатся, приложение сообщит об этом. Можно выбрать тариф «${TARIFFS.basic.label}», тариф «${TARIFFS.premium.label}» или дополнительный пакет сообщений. Если вы никогда не покупали тариф или пакет, бесплатные сообщения возвращаются через ${formatMonths(free.renewMonths)} после вашего последнего сообщения.</li>
    </ol>

    <h2>Оплата и получение доступа</h2>
    <ul>
      <li>Оплата проходит через платёжный сервис Робокасса (ООО «Робо.Ру»).</li>
      <li>Платный тариф оформляется подпиской и оплачивается банковской картой: стоимость списывается каждые ${basic.periodDays} дней, пока вы не отключите подписку в приложении или письмом на <a href="mailto:${SELLER.email}">${SELLER.email}</a>. После отключения тариф действует до конца оплаченного срока. Если списание не прошло, новый срок не начинается.</li>
      <li>Неиспользованные сообщения тарифа не переносятся на следующий срок.</li>
      <li>Пакеты покупаются разово, когда вам нужно: способы оплаты, например банковские карты и СБП, определяет платёжный сервис.</li>
      <li>Это услуга в электронном виде, доставки нет. Доступ к оплаченному тарифу открывается автоматически на вашей учётной записи сразу после подтверждения оплаты.</li>
      <li>Кассовый чек приходит на адрес электронной почты, указанный при оплате, в том числе при каждом списании.</li>
      <li>Стоимость указана в рублях. Изменение тарифов не затрагивает уже оплаченные периоды.</li>
    </ul>

    <h2>Возврат</h2>
    <p>В течение 3 календарных дней с начала каждого нового оплаченного периода подписки, включая автопродление, можно запросить полный возврат за этот период, если использовано не более 3 диалоговых пар (одна пара: ваше сообщение и ответ на него). Напишите на <a href="mailto:${SELLER.email}">${SELLER.email}</a> с темой письма «Возврат». Возврат производится в течение 10 календарных дней, если законом не установлен более короткий срок, тем же способом, которым вы платили. Это дополнительная гарантия, она не ограничивает право отказаться от договора в любое время. Полные условия - в <a href="/offer.html#sec-6">разделе 6 договора-оферты</a>.</p>

    <h2>Важно знать</h2>
    <section data-tariff-explanations>
    <p>На платных тарифах можно прикреплять документы .txt, .md, .docx, .pdf и картинки: на тарифе «${basic.label}» до ${basic.files} файлов и ${basic.pictures} картинок в месяц, на тарифе «${premium.label}» до ${premium.files} файлов и ${premium.pictures} картинок. Диктовка распознаётся моделью искусственного интеллекта российского поставщика: ${basic.voiceMinutes} минут в месяц на тарифе «${basic.label}» и ${premium.voiceMinutes} минут на тарифе «${premium.label}» (вместе с «Слушать»), одна запись до ${Math.round(DICTATED_CHARS_LIMIT / 900)} минут; когда минуты закончились, речь распознаётся на самом устройстве.</p>
    <p>С тарифа «${basic.label}» можно перейти на тариф «${premium.label}»: оплачивается полная цена, начинается новый срок ${premium.periodDays} дней, дальше списания идут по тарифу «${premium.label}», остаток сообщений тарифа «${basic.label}» не переносится, купленные пакеты и беседы сохраняются. Чтобы перейти на тариф дешевле, отключите подписку и оформите другой тариф после окончания оплаченного срока.</p>
    <p class="note" data-beta>Сейчас идёт бета-тестирование. После его окончания цены и объём ресурсов в тарифах могут измениться. Изменения не затрагивают уже оплаченный период и купленные пакеты.</p>
    </section>
    <p class="note">StaySee AI не является психологической, психотерапевтической или медицинской помощью и не заменяет консультацию специалиста. Если вам тяжело, обратитесь к специалисту. Линия психологической кризисной поддержки МЧС: +7 (495) 989-50-50. При угрозе жизни или физической опасности: 112 или 103. Сервис предназначен для лиц старше 18 лет.</p>
    <p>Подробнее об условиях: <a href="/offer.html">договор-оферта</a> и <a href="/contacts.html">контакты продавца</a>.</p>`;
}

function contactsBody() {
  return `<h1>Контакты и реквизиты</h1>
    <p class="lead">Если нужна помощь, вопрос по оплате или возврат, напишите на электронную почту. Ответ на письмо с претензией мы отправляем в течение 10 рабочих дней.</p>

    <div class="details">
      <div>Продавец</div><div>${esc(SELLER.name)}</div>
      <div>ИНН</div><div>${SELLER.inn}</div>
      <div>ОГРНИП</div><div>${SELLER.ogrnip}</div>
      <div>Электронная почта</div><div><a href="mailto:${SELLER.email}">${SELLER.email}</a></div>
      <div>Сайт</div><div>stayseeai.online</div>
      <div>Приложение</div><div><a href="${APP_URL}">app.stayseeai.online</a></div>
      <div>ВКонтакте</div><div><a href="${SELLER.vk}">@staysee_ai</a></div>
      <div>Telegram</div><div><a href="${SELLER.telegram}">@StaySee_AI</a></div>
    </div>

    <h2>О чём писать</h2>
    <ul>
      <li>Возврат оплаты: тема письма «Возврат».</li>
      <li>Претензия: тема письма «Претензия».</li>
      <li>Вопросы по работе приложения, тарифам и оплате.</li>
      <li>Вопросы о персональных данных: подробности в <a href="/app-privacy.html">политике обработки персональных данных</a>.</li>
    </ul>`;
}

function documentBody(md) {
  const html = mdToHtml(md);
  // "# Title" then "## Subtitle": the subtitle reads as the page's lead line.
  return html.replace(/^(<h1>.*?<\/h1>)\s*<h2>(.*?)<\/h2>/s, '$1\n    <p class="lead">$2</p>');
}

/** All pages as { file: html }. `docs` carries the markdown of the three legal documents. */
export function buildSitePages(docs) {
  const description = {
    "referral-rules.html": "Правила реферальной программы StaySee AI: приглашения, скидки, начисление и использование баллов, возвраты.",
    "pricing.html": `Тарифы StaySee AI: «${TARIFFS.free.label}» на ${TARIFFS.free.messages} сообщений, «${TARIFFS.basic.label}» и «${TARIFFS.premium.label}». Стоимость, состав, оплата и возврат.`,
    "offer.html": "Договор-оферта сервиса StaySee AI.",
    "app-privacy.html": "Политика обработки персональных данных приложения StaySee AI.",
    "consent.html": "Согласие на обработку персональных данных при использовании приложения StaySee AI.",
    "contacts.html": "Контакты и реквизиты продавца сервиса StaySee AI.",
  };
  const bodies = {
    "referral-rules.html": { eyebrow: "Документы", body: documentBody(docs.referralRules) },
    "pricing.html": { eyebrow: "Тарифы", body: pricingBody() },
    "offer.html": { eyebrow: "Документы", body: documentBody(docs.offer) },
    "app-privacy.html": { eyebrow: "Документы", body: documentBody(docs.privacy) },
    "consent.html": { eyebrow: "Документы", body: documentBody(docs.consent) },
    "contacts.html": { eyebrow: "Контакты", body: contactsBody() },
  };
  const pages = {};
  for (const page of PAGES) {
    pages[page.file] = layout({
      file: page.file,
      title: page.title,
      description: description[page.file],
      eyebrow: bodies[page.file].eyebrow,
      body: bodies[page.file].body,
    });
  }
  return pages;
}
