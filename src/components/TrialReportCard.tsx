import { useEffect, useRef, useState } from 'react';
import { useTheme } from '../context/ThemeContext';
import type { MonthSummaryDeps } from '../lib/monthSummaryDeps';
import type { MonthAnswer } from '../lib/monthSummaryView';
import { TRIAL_REPORT_COPY } from '../lib/trialReportView';
import { SummaryText } from './SummaryText';
import { revealInMessageList } from '../lib/chatScroll';

/** How often the card asks while the report is being made. */
const ASK_AGAIN_MS = 4_000;

/**
 * «Твои итоги и открытия» in the conversation when the free messages are out: it asks for itself, waits and shows the
 * report with the way to a plan. Give it a key by the conversation.
 * replyPending: the last reply is still coming. The server has started the report with that message, so the card only
 * says that it is being made and asks about it afterwards.
 */
export function TrialReportCard({ userId, conversationId, deps, onConnect, replyPending = false }: { userId: string; conversationId: string; deps: MonthSummaryDeps; onConnect(): void; replyPending?: boolean }) {
  const { theme } = useTheme();
  const [answer, setAnswer] = useState<MonthAnswer | null>(null);
  const [content, setContent] = useState<string | null>(null);
  // It starts the work by itself once; after a failure the person decides.
  const asked = useRef(false);
  const card = useRef<HTMLElement>(null);

  useEffect(() => {
    if (replyPending) return;
    let here = true;
    void deps.ask(conversationId, userId, 'status').then((found) => { if (here) setAnswer(found); });
    return () => { here = false; };
  }, [deps, conversationId, userId, replyPending]);

  const state = answer?.state;
  useEffect(() => {
    if ((state !== 'available' && state !== 'failed') || asked.current) return;
    asked.current = true;
    void deps.ask(conversationId, userId, 'start').then(setAnswer);
  }, [state, deps, conversationId, userId]);

  const running = state === 'running';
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
        setAnswer(found);
      }, ASK_AGAIN_MS);
    };
    askAgain();
    return () => { here = false; window.clearTimeout(timer); };
  }, [running, deps, conversationId, userId]);

  useEffect(() => {
    if (state !== 'done') return;
    let here = true;
    void deps.fetch(userId, conversationId).then((found) => { if (here) setContent(found?.[0]?.content ?? null); });
    return () => { here = false; };
  }, [state, deps, userId, conversationId]);

  // Reveal the beginning only in the message list. scrollIntoView also scrolls
  // overflow:hidden ancestors and can hide the fixed chat header/composer.
  useEffect(() => {
    const node=card.current;
    if(content&&node)revealInMessageList(node.closest<HTMLElement>('[data-chat-messages]'),node);
  }, [content]);

  const making = replyPending || running || state === 'available';
  const failed = state === 'failed' && asked.current;
  if (!content && !making && !failed) return null;

  return (
    <section ref={card} data-trial-report className={`rounded-2xl border px-4 py-4 ${theme.surface} ${theme.border}`}>
      <p className={`${theme.textPrimary} text-base font-light`}>{TRIAL_REPORT_COPY.title}</p>
      {content ? (
        <>
          <p className={`${theme.textMuted} mt-1 text-xs font-light`}>{TRIAL_REPORT_COPY.intro}</p>
          <div className="mt-2">
            <SummaryText content={content} />
          </div>
          <p className={`${theme.textSecondary} mt-4 text-sm font-light leading-relaxed`}>{TRIAL_REPORT_COPY.weekly}</p>
          <button data-usage-id="TrialReportCard.button.1" type="button" onClick={onConnect} className={`mt-3 w-full rounded-xl border py-3 text-sm font-light ${theme.btnBg} ${theme.btnBgHover} ${theme.btnBorder} ${theme.btnBorderHover} ${theme.btnText}`}>
            {TRIAL_REPORT_COPY.connect}
          </button>
        </>
      ) : failed ? (
        <>
          <p role="status" className={`${theme.textSecondary} mt-2 text-sm font-light`}>{TRIAL_REPORT_COPY.failed}</p>
          <button data-usage-id="TrialReportCard.button.2" type="button" onClick={() => void deps.ask(conversationId, userId, 'start').then(setAnswer)} className={`mt-3 text-sm font-light underline decoration-dotted underline-offset-4 ${theme.btnText}`}>
            {TRIAL_REPORT_COPY.again}
          </button>
        </>
      ) : (
        <p role="status" className={`${theme.textSecondary} mt-2 text-sm font-light leading-relaxed animate-pulse`}>{TRIAL_REPORT_COPY.making}</p>
      )}
    </section>
  );
}
