import { createRoot } from 'react-dom/client';
import { MonthSummarySection } from '../../src/components/MonthSummarySection';
import { ThemeProvider } from '../../src/context/ThemeContext';
import type { MonthSummaryDeps } from '../../src/lib/monthSummaryDeps';
import type { MonthAnswer } from '../../src/lib/monthSummaryView';
import type { ProgressEntry } from '../../src/lib/progressDiary';
import '../../src/index.css';

// «Итоги месяца» on the screen, with the server played by this page. The result lands in window.__monthResult.

const TEXT = `## Коротко о месяце
Вымышленный разбор для проверки экрана: месяц был **плотным**.

## Что было важным
- Работа, 02.11: «взяла ещё смену»
- Сон, 14.11: «опять не выспалась»

## Два вопроса на следующий месяц
1. Что помогает отдыхать?`;

let answer: MonthAnswer = { state: 'available' };
let entries: ProgressEntry[] = [];
let asked = 0;
let started = 0;
const deps: MonthSummaryDeps = {
  ask: async (_conversation, _user, action) => {
    if (action === 'start') {
      started += 1;
      answer = { state: 'running' };
      return answer;
    }
    if (answer.state === 'running') {
      asked += 1;
      // The first time the request «does not get through»: the screen must keep asking.
      if (asked === 1) return { state: 'refused' };
      entries = [{ id: 'e1', user_id: 'u', entry_date: '2026-11-30', entry_type: 'monthly', content: TEXT, conversation_id: 'c', created_at: '2026-11-30T10:00:00Z' }];
      answer = { state: 'wait', nextAt: '2026-12-30T10:00:00Z' };
    }
    return answer;
  },
  fetch: async () => entries,
  remove: async (id) => {
    entries = entries.filter((entry) => entry.id !== id);
    return true;
  },
};

createRoot(document.getElementById('root')!).render(
  <ThemeProvider>
    <div className="p-4">
      <MonthSummarySection userId="u" conversationId="c" deps={deps} />
    </div>
  </ThemeProvider>,
);

const pause = (ms = 150) => new Promise((resolve) => setTimeout(resolve, ms));
const section = () => document.querySelector<HTMLElement>('[data-month-summary]')!;
const words = () => section().textContent ?? '';
const makeButton = () => [...section().querySelectorAll('button')].find((b) => /динамику месяца|Динамика месяца|Готовлю/i.test(b.textContent ?? ''))!;
const check = (yes: unknown, message: string) => { if (!yes) throw Error(message); };
const until = async (done: () => unknown, message: string) => {
  for (let i = 0; i < 200; i += 1) {
    if (done()) return;
    await pause(100);
  }
  throw Error(message);
};

async function run() {
  const passed: string[] = [];
  const done = (value: unknown) => { (window as unknown as { __monthResult: unknown }).__monthResult = value; };
  try {
    await until(() => section() && !makeButton().disabled, 'кнопка не включилась');
    passed.push('кнопка доступна');
    makeButton().click();
    await until(() => words().includes('экран можно закрыть'), 'нет сообщения о том, что готовится');
    check(makeButton().disabled, 'во время работы кнопку можно нажать ещё раз');
    check(started === 1, 'запрошено не один раз');
    passed.push('пока готовится, кнопка выключена и есть пояснение');
    await until(() => section().querySelector('[data-month-entry]'), 'итоги не появились (после неудачного опроса тоже)');
    await until(() => makeButton().textContent?.includes('доступна 30 декабря'), 'нет даты следующих');
    check(section().querySelector('[data-month-entry] button')?.textContent === 'Обзор от 30 ноября 2026 г.', 'у вкладки нет даты');
    check(words().includes('Коротко о месяце') && !words().includes('##') && !words().includes('**'), 'значки разметки видны');
    check(section().querySelector('strong')?.textContent === 'плотным', 'выделение не показано');
    check(makeButton().disabled, 'кнопка включена в течение 30 дней');
    passed.push('итоги появляются сами, без значков разметки, с датой следующих');
    check(document.documentElement.scrollWidth <= window.innerWidth, 'страница шире экрана');
    passed.push('помещается по ширине');
    if (location.search.includes('hold')) return done({ ok: true, held: true });
    const head = section().querySelector<HTMLButtonElement>('[data-month-entry] button')!;
    head.click();
    await pause();
    check(!words().includes('Коротко о месяце'), 'не сворачивается');
    head.click();
    await pause();
    passed.push('сворачивается и открывается');
    section().querySelector<HTMLButtonElement>('[data-month-entry] button[aria-label]')!.click();
    await pause();
    [...section().querySelectorAll('button')].find((b) => b.textContent === 'Да')!.click();
    await until(() => !section().querySelector('[data-month-entry]'), 'не удаляется');
    passed.push('удаляется после подтверждения');
    done({ ok: true, passed });
  } catch (error) {
    done({ ok: false, passed, error: String(error) });
  }
}
void run();
