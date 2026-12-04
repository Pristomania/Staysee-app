import { useCallback, useEffect, useState } from 'react';
import { useTheme } from '../context/ThemeContext';
import type { MonthSummaryDeps } from '../lib/monthSummaryDeps';
import { monthNote, type MonthAnswer } from '../lib/monthSummaryView';
import type { ProgressEntry } from '../lib/progressDiary';
import { ConfirmDeleteButton } from './ConfirmDeleteButton';
import { UpgradeButton } from './UpgradeButton';
import { SummaryText } from './SummaryText';
import { ReviewCard } from './ReviewCard';
import { useDeadlineReached } from '../lib/useDeadlineReached';

/** How often the screen asks while a summary is being made. */
const ASK_AGAIN_MS = 5_000;

const dateOf = (iso: string) => new Date(iso).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' });

/** «Итоги месяца» inside the dynamics of one conversation. Give it a key by the conversation. */
export function MonthSummarySection({ userId, conversationId, deps }: { userId: string; conversationId: string; deps: MonthSummaryDeps }) {
  const { theme } = useTheme();
  const [answer, setAnswer] = useState<MonthAnswer | null>(null);
  const [entries, setEntries] = useState<ProgressEntry[]>([]);
  const [sending, setSending] = useState(false);
  const [readError, setReadError] = useState(false);
  // The newest is open; the person opens the older ones.
  const [openId, setOpenId] = useState<string | null | undefined>(undefined);

  const readEntries = useCallback(async () => {
    const found = await deps.fetch(userId, conversationId);
    setReadError(found === null);
    if (found) setEntries(found);
  }, [deps, userId, conversationId]);

  useEffect(() => {
    let here = true;
    void readEntries();
    void deps.ask(conversationId, userId, 'status').then((found) => { if (here) setAnswer(found); });
    return () => { here = false; };
  }, [deps, conversationId, userId, readEntries]);

  // While it is being made, the screen asks until it ends; leaving the screen does not stop the work on the server.
  const running = answer?.state === 'running';
  useEffect(() => {
    if (!running) return;
    let here = true;
    let timer = 0;
    const askAgain = () => {
      timer = window.setTimeout(async () => {
        const found = await deps.ask(conversationId, userId, 'status');
        if (!here) return;
        // A request that did not get through says nothing about the work: ask again.
        if (found.state === 'running' || found.state === 'refused' || found.state === 'unavailable') return askAgain();
        await readEntries();
        if (!here) return;
        setOpenId(undefined);
        setAnswer(found);
      }, ASK_AGAIN_MS);
    };
    askAgain();
    return () => { here = false; window.clearTimeout(timer); };
  }, [running, deps, conversationId, userId, readEntries]);

  async function start() {
    setSending(true);
    setAnswer(await deps.ask(conversationId, userId, 'start'));
    setSending(false);
  }

  async function remove(id: string) {
    if (await deps.remove(id)) await readEntries();
  }

  const deadlineReached = useDeadlineReached(answer?.state === 'wait' ? answer.nextAt : null);
  const waiting = answer?.state === 'wait' && !deadlineReached;
  const note = answer ? monthNote(answer.state === 'wait' && deadlineReached ? { state: 'available' } : answer) : null;
  const open = openId === undefined ? entries[0]?.id : openId;

  const renderEntry = (entry: ProgressEntry) => (
    <div key={entry.id} data-month-entry>
      <ReviewCard title={`Обзор от ${dateOf(entry.created_at)}`} open={open === entry.id} onToggle={() => setOpenId(open === entry.id ? null : entry.id)}>
        <SummaryText content={entry.content} />
        <div className="mt-3 flex justify-end"><ConfirmDeleteButton theme={theme} confirmPrompt="Удалить итоги?" onConfirm={() => void remove(entry.id)} /></div>
      </ReviewCard>
    </div>
  );
  return <div data-month-summary className="pb-6">
    {readError && <p role="alert" className="mb-4 text-sm text-red-400">Не удалось загрузить сохранённые обзоры. Попробуйте открыть раздел ещё раз.</p>}
    <section>
      <div className="mb-6">
        <button data-usage-id="MonthSummarySection.button.1" type="button" disabled={!note?.canStart || sending}
          onClick={() => void start()} className={`w-full rounded-lg border px-4 py-3 text-sm disabled:cursor-default ${theme.btnBg} ${theme.btnBorder} ${!note?.canStart || sending ? theme.textSecondary : theme.btnText}`}>
          {running || sending ? 'Готовлю итоги…' : waiting && answer?.state === 'wait'
            ? `Динамика месяца · доступна ${dateOf(answer.nextAt)}`
            : 'Создать динамику месяца'}
        </button>
        {!answer && <p role="status" className={`mt-2 text-xs ${theme.textSecondary}`}>Проверяю доступность обзора…</p>}
        {!waiting && note?.text && <p role="status" className={`mt-2 text-xs leading-relaxed ${theme.textSecondary}`}>{note.text}</p>}
        {note?.upgrade && <div className="mt-3"><UpgradeButton /></div>}
      </div>
      <div className="mb-4"><h2 className={`text-base ${theme.textPrimary}`}>Взгляд StaySee на месяц</h2>
        {!entries.length && <p className={`mt-1 text-xs ${theme.textSecondary}`}>Последние 30 дней этой беседы</p>}
      </div>
      {entries.length ? <div className="space-y-3">{entries.map(renderEntry)}</div> :
        <p className={`text-sm leading-relaxed ${theme.textSecondary}`}>Что было важным, что менялось и к чему вы возвращались за месяц — с цитатами из разговора.</p>}
    </section>
  </div>;
}
