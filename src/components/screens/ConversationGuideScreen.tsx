import { useLayoutEffect, useReducer, useRef, useState } from 'react';
import { Check, ChevronDown, Copy, MessageCircle, Sparkles } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { useTheme } from '../../context/ThemeContext';
import { GUIDE_TOPICS, OPEN_STARTER, guideReducer, initialGuideState } from '../../lib/conversationGuide';
import { ScreenBackHeader, StickyScreenLayout } from '../layout';

export function ConversationGuideContent({ onBack, onConversations }: {
  onBack: () => void;
  onConversations: () => void;
}) {
  const { theme } = useTheme();
  const [state, dispatch] = useReducer(guideReducer, initialGuideState);
  const [openTopic, setOpenTopic] = useState<string | null>(null);
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied' | 'error'>('idle');
  const contentRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const listScroll = useRef(0);
  const lastSelection = useRef<string | null>(null);
  const selectionVersion = useRef(0);
  const selected = [OPEN_STARTER, ...GUIDE_TOPICS.flatMap(t => t.situations)].find(s => s.id === state.selectedId);
  const text = selected ? state.drafts[selected.id] ?? selected.prompt : '';
  const card = `rounded-2xl border ${theme.border} ${theme.surface}`;
  const action = `rounded-xl border ${theme.border} ${theme.surfaceHover} ${theme.btnText} px-4 py-3 text-sm transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2`;

  useLayoutEffect(() => {
    const viewport = contentRef.current?.closest<HTMLElement>('[tabindex="-1"]');
    if (selected) {
      if (viewport) viewport.scrollTop = 0;
      headingRef.current?.focus({ preventScroll: true });
    } else if (lastSelection.current) {
      if (viewport) viewport.scrollTop = listScroll.current;
      contentRef.current?.querySelector<HTMLElement>(`[data-guide-situation="${lastSelection.current}"]`)?.focus({ preventScroll: true });
    }
  }, [selected]);

  function select(id: string) {
    listScroll.current = contentRef.current?.closest<HTMLElement>('[tabindex="-1"]')?.scrollTop ?? 0;
    lastSelection.current = id;
    selectionVersion.current += 1;
    setCopyStatus('idle');
    dispatch({ type: 'select', id });
  }

  function backToSituations() {
    selectionVersion.current += 1;
    setCopyStatus('idle');
    dispatch({ type: 'back' });
  }

  async function copy() {
    if (!text.trim()) return;
    const version = ++selectionVersion.current;
    try {
      await navigator.clipboard.writeText(text);
      if (version === selectionVersion.current) setCopyStatus('copied');
    } catch {
      if (version === selectionVersion.current) setCopyStatus('error');
    }
  }

  return (
    <StickyScreenLayout header={(
      <ScreenBackHeader pinned title="Как начать беседу" onBack={selected ? backToSituations : onBack}
        backLabel={selected ? 'К ситуациям' : 'В контекст'} />
    )}>
      <div ref={contentRef}>{selected ? (
        <section aria-labelledby="guide-example-title" className="space-y-5">
          <button type="button" onClick={backToSituations} className={`text-sm ${theme.btnText} py-2`}>К ситуациям</button>
          <h2 ref={headingRef} tabIndex={-1} id="guide-example-title" className={`${theme.textPrimary} text-lg sm:text-xl font-light leading-relaxed break-words outline-none`}>{selected.label}</h2>
          <p className={`${theme.textSecondary} text-sm leading-relaxed`}>Это только начало. Измени слова, чтобы они были похожи на твои.</p>
          <div>
            <label htmlFor="guide-draft" className={`block ${theme.textSecondary} text-xs mb-2`}>Начало сообщения</label>
            <textarea id="guide-draft" rows={8} value={text}
              onChange={event => {
                selectionVersion.current += 1;
                setCopyStatus('idle');
                dispatch({ type: 'edit', text: event.target.value });
              }}
              className={`w-full min-h-[220px] rounded-2xl border p-4 resize-y text-base leading-relaxed ${theme.inputBg} ${theme.inputBorder} ${theme.inputBorderFocus} ${theme.inputText}`} />
          </div>
          <div className="flex flex-wrap gap-3">
            <button type="button" disabled={!text.trim()} onClick={() => void copy()} className={`${action} inline-flex items-center gap-2 disabled:opacity-40`}>
              {copyStatus === 'copied' ? <Check className="w-4 h-4" aria-hidden="true" /> : <Copy className="w-4 h-4" aria-hidden="true" />}Скопировать
            </button>
            <button type="button" onClick={onConversations} className={action}>К беседам</button>
          </div>
          <p role="status" aria-live="polite" className={`${theme.textSecondary} text-sm leading-relaxed`}>
            {copyStatus === 'copied' ? 'Текст скопирован. Можно вставить его в выбранную беседу.'
              : copyStatus === 'error' ? 'Не удалось скопировать. Выдели текст в поле и скопируй вручную.'
                : 'Ничего не отправится автоматически. Скопируй текст, затем выбери беседу и вставь его.'}
          </p>
        </section>
      ) : (
        <div className="space-y-5">
          <p className={`${theme.textSecondary} text-sm leading-relaxed`}>Не обязательно сразу понимать, что с тобой происходит. Можно начать с одного случая, мысли или ощущения. Выбери то, что сейчас ближе, или напиши по-своему.</p>
          <button type="button" data-guide-situation={OPEN_STARTER.id} onClick={() => select(OPEN_STARTER.id)} className={`${card} w-full text-left p-4 flex items-center gap-3 ${theme.surfaceHover}`}>
            <MessageCircle className={`w-5 h-5 shrink-0 ${theme.btnText}`} strokeWidth={1.5} aria-hidden="true" />
            <span className={`${theme.textPrimary} text-sm`}>{OPEN_STARTER.label}</span>
          </button>
          <div className="space-y-3">
            {GUIDE_TOPICS.map(topic => {
              const expanded = openTopic === topic.id;
              const positive = topic.id === 'everyday';
              return (
                <section key={topic.id} data-guide-topic={topic.id} className={`${card} overflow-hidden ${positive ? 'border-[#c9a96e]/50' : ''}`}>
                  <h2>
                    <button type="button" aria-expanded={expanded} aria-controls={`guide-topic-${topic.id}`}
                      onClick={() => setOpenTopic(expanded ? null : topic.id)}
                      className={`w-full p-4 text-left flex items-start gap-3 ${theme.surfaceHover} transition-colors`}>
                      {positive && <Sparkles className={`w-5 h-5 mt-0.5 shrink-0 ${theme.btnText}`} strokeWidth={1.5} aria-hidden="true" />}
                      <span className="min-w-0 flex-1">
                        <span className={`block ${theme.textPrimary} text-[15px] leading-snug`}>{topic.title}</span>{' '}
                        <span className={`block mt-1.5 ${theme.textSecondary} text-xs leading-relaxed`}>{topic.subtitle}</span>
                      </span>
                      <ChevronDown className={`w-4 h-4 mt-1 shrink-0 ${theme.textSecondary} transition-transform ${expanded ? 'rotate-180' : ''}`} aria-hidden="true" />
                    </button>
                  </h2>
                  {expanded && <div id={`guide-topic-${topic.id}`} className={`border-t ${theme.border} p-2 space-y-1`}>
                    {topic.situations.map(situation => (
                      <button key={situation.id} type="button" data-guide-situation={situation.id} onClick={() => select(situation.id)}
                        className={`w-full text-left rounded-xl px-3 py-3 ${theme.surfaceHover} ${theme.textPrimary} text-sm font-light leading-relaxed`}>
                        {situation.label}
                      </button>
                    ))}
                  </div>}
                </section>
              );
            })}
          </div>
        </div>
      )}</div>
    </StickyScreenLayout>
  );
}

export function ConversationGuideScreen() {
  const { navigateBack, navigateTo } = useApp();
  return <ConversationGuideContent onBack={navigateBack} onConversations={() => navigateTo('main')} />;
}
