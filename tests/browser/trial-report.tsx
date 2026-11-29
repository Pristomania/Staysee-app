import { createRoot } from 'react-dom/client';
import { TrialReportCard } from '../../src/components/TrialReportCard';
import { ThemeProvider } from '../../src/context/ThemeContext';
import type { MonthSummaryDeps } from '../../src/lib/monthSummaryDeps';
import type { MonthAnswer } from '../../src/lib/monthSummaryView';
import '../../src/index.css';

// «Твои итоги и открытия», with the server played by this page. The result lands in window.__trialResult.

const TEXT = `## Что повторялось
Вымышленный отчёт для проверки экрана: разговор не раз возвращался к работе (02.11, 14.11).

## Что изменилось
К середине срока появилась тема отдыха.

## Что запомнилось
- Смена, 02.11: «взяла ещё смену»
- Сон, 14.11: «опять не выспалась»`;

/** A server that fails the first making and manages the second. */
function server(failsFirst: boolean) {
  let answer: MonthAnswer = { state: 'available' };
  let starts = 0;
  const deps: MonthSummaryDeps = {
    ask: async (_conversation, _user, action) => {
      if (action === 'start') {
        starts += 1;
        answer = { state: 'running' };
        return answer;
      }
      if (answer.state === 'running') answer = { state: failsFirst && starts === 1 ? 'failed' : 'done' };
      return answer;
    },
    fetch: async () => [{ id: 'e', user_id: 'u', entry_date: '2026-11-29', entry_type: 'trial', content: TEXT, conversation_id: 'c', created_at: '2026-11-29T10:00:00Z' }],
    remove: async () => true,
  };
  return { deps, starts: () => starts };
}

let connected = 0;
const first = server(false);
const second = server(true);
const notDue: MonthSummaryDeps = { ask: async () => ({ state: 'not_due' }), fetch: async () => [], remove: async () => true };
const showSecond = location.search.includes('failure');

createRoot(document.getElementById('root')!).render(
  <ThemeProvider>
    <div className="p-4 space-y-4">
      <TrialReportCard userId="u" conversationId="c" deps={showSecond ? second.deps : first.deps} onConnect={() => { connected += 1; }} />
      <div data-not-due><TrialReportCard userId="u" conversationId="d" deps={notDue} onConnect={() => {}} /></div>
    </div>
  </ThemeProvider>,
);

const pause = (ms = 150) => new Promise((resolve) => setTimeout(resolve, ms));
const card = () => document.querySelector<HTMLElement>('[data-trial-report]');
const words = () => card()?.textContent ?? '';
const button = (label: string) => [...(card()?.querySelectorAll('button') ?? [])].find((b) => b.textContent === label);
const check = (yes: unknown, message: string) => { if (!yes) throw Error(message); };
const until = async (done: () => unknown, message: string) => {
  for (let i = 0; i < 150; i += 1) {
    if (done()) return;
    await pause(100);
  }
  throw Error(message);
};

async function run() {
  const passed: string[] = [];
  const done = (value: unknown) => { (window as unknown as { __trialResult: unknown }).__trialResult = value; };
  const source = showSecond ? second : first;
  try {
    await until(() => words().includes('Стэйси собирает твои итоги'), 'сам не начал');
    check(document.querySelector('[data-not-due]')!.textContent === '', 'показан тому, кому не положено');
    passed.push('начинает сам и говорит, что собирает; кому не положено, не виден');
    if (showSecond) {
      await until(() => words().includes('Не получилось собрать итоги'), 'о неудаче не сказано');
      await pause(500);
      check(source.starts() === 1, 'после неудачи начал снова без человека');
      button('Попробовать ещё раз')!.click();
      passed.push('после неудачи ждёт человека и пробует снова');
    }
    await until(() => button('Подключить тариф'), 'отчёт не появился');
    for (const text of ['Твои итоги и открытия', 'Вот что Стэйси уже поняла о тебе', 'Что повторялось', 'Что изменилось', 'Что запомнилось', 'После подключения тарифа такая динамика будет доступна каждую неделю.']) {
      check(words().includes(text), `нет строки: ${text}`);
    }
    check(!/оплат|₽|##/i.test(words()), 'есть слова об оплате или значки разметки');
    check(source.starts() === (showSecond ? 2 : 1), `начинал ${source.starts()} раз`);
    check(document.documentElement.scrollWidth <= window.innerWidth, 'страница шире экрана');
    passed.push('отчёт с тремя разделами, подписью и кнопкой, без слов об оплате');
    if (location.search.includes('hold')) return done({ ok: true, held: true });
    button('Подключить тариф')!.click();
    await pause();
    check(connected === 1, 'кнопка не ведёт к тарифам');
    passed.push('«Подключить тариф» ведёт дальше');
    done({ ok: true, passed });
  } catch (error) {
    done({ ok: false, passed, error: String(error) });
  }
}
void run();
