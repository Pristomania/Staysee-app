import { useCallback, useEffect, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import type { MonthSummaryDeps } from '../lib/monthSummaryDeps';
import { monthNote, summaryBlocks, type MonthAnswer } from '../lib/monthSummaryView';
import type { ProgressEntry } from '../lib/progressDiary';
import { ConfirmDeleteButton } from './ConfirmDeleteButton';
import { useSectionLabelClass } from './layout';

/** How often the screen asks while a summary is being made. */
const ASK_AGAIN_MS = 5_000;

const dateOf = (iso: string) => new Date(iso).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' });

function SummaryText({ content }: { content: string }) {
  const { theme } = useTheme();
  return (
    <div className="space-y-1.5">
      {summaryBlocks(content).map((block, index) => {
        const words = block.parts.map((part, at) => (part.bold ? <strong key={at} className="font-medium">{part.text}</strong> : <span key={at}>{part.text}</span>));
        if (block.kind === 'heading') return <p key={index} className={`${theme.textPrimary} pt-2 text-sm font-normal`}>{words}</p>;
        if (block.kind === 'item') return <p key={index} className={`${theme.textSecondary} relative pl-3.5 text-sm font-light leading-relaxed`}><span className="absolute left-0">•</span>{words}</p>;
        return <p key={index} className={`${theme.textSecondary} text-sm font-light leading-relaxed`}>{words}</p>;
      })}
    </div>
  );
}

/** «Итоги месяца» inside the dynamics of one conversation. Give it a key by the conversation. */
export function MonthSummarySection({ userId, conversationId, cardClass, deps }: { userId: string; conversationId: string; cardClass: string; deps: MonthSummaryDeps }) {
  const { theme } = useTheme();
  const sectionLabel = useSectionLabelClass();
  const [answer, setAnswer] = useState<MonthAnswer | null>(null);
  const [entries, setEntries] = useState<ProgressEntry[]>([]);
  const [sending, setSending] = useState(false);
  // The newest is open; the person opens the older ones.
  const [openId, setOpenId] = useState<string | null | undefined>(undefined);

  const readEntries = useCallback(async () => {
    const found = await deps.fetch(userId, conversationId);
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
        if (found.state === 'running' || found.state === 'refused') return askAgain();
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

  const note = answer ? monthNote(answer) : null;
  const open = openId === undefined ? entries[0]?.id : openId;

  return (
    <div data-month-summary className="space-y-2">
      <section className={`${cardClass} px-4 py-4`}>
        <p className={sectionLabel}>Итоги месяца</p>
        <p className={`${theme.textMuted} mt-2 mb-3 text-xs font-light leading-relaxed`}>
          Разбор последних 30 дней этой беседы: что было важным, что менялось и что повторялось, с вашими словами дословно.
        </p>
        {note?.text && <p role="status" className={`${theme.textSecondary} mb-3 text-xs font-light leading-relaxed`}>{note.text}</p>}
        <button
          type="button"
          disabled={!note?.canStart || sending}
          onClick={() => void start()}
          className={`w-full rounded-xl border py-2.5 text-sm font-light tracking-wide disabled:opacity-40 ${theme.btnBg} ${theme.btnBorder} ${theme.btnText}`}
        >
          {running || sending ? 'Готовлю итоги…' : 'Сделать итоги месяца'}
        </button>
      </section>
      {entries.map((entry) => (
        <section key={entry.id} data-month-entry className={`${cardClass} px-4 py-3`}>
          <button type="button" aria-expanded={open === entry.id} onClick={() => setOpenId(open === entry.id ? null : entry.id)} className="flex w-full items-center justify-between gap-3 text-left">
            <span className={`${theme.textPrimary} text-sm font-light`}>Итоги от {dateOf(entry.created_at)}</span>
            <ChevronDown className={`h-4 w-4 shrink-0 ${theme.textMuted} transition-transform ${open === entry.id ? 'rotate-180' : ''}`} strokeWidth={1.5} />
          </button>
          {open === entry.id && (
            <div className="mt-1">
              <SummaryText content={entry.content} />
              <div className="mt-3 flex justify-end">
                <ConfirmDeleteButton theme={theme} confirmPrompt="Удалить итоги?" onConfirm={() => void remove(entry.id)} />
              </div>
            </div>
          )}
        </section>
      ))}
    </div>
  );
}
