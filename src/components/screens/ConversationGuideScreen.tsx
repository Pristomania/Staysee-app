import { useLayoutEffect, useReducer, useRef, useState } from 'react';
import {
  Baby, BatteryLow, Brain, Briefcase, Check, ChevronDown, Compass, Copy,
  Footprints, Heart, HeartCrack, MessageCircle, Scale, Sparkles, User, Users, Waves, Zap,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { useTheme } from '../../context/ThemeContext';
import { GUIDE_TOPICS, OPEN_STARTER, guideReducer, initialGuideState } from '../../lib/conversationGuide';
import { ScreenBackHeader, StickyScreenLayout } from '../layout';
import { captureUsageScope, trackUsage } from '../../lib/productUsage/runtime';

const TOPIC_ICONS = {
  tired: BatteryLow, worries: Brain, couple: Heart, self: User,
  boundaries: Scale, loneliness: MessageCircle, everyday: Sparkles, parents: Users,
  work: Briefcase, breakup: HeartCrack, parenting: Baby, direction: Compass,
  feelings: Waves, support: Footprints,
};

export function ConversationGuideContent({ onBack, onConversations }: {
  onBack: () => void;
  onConversations: () => void;
}) {
  const { theme } = useTheme();
  const [state, dispatch] = useReducer(guideReducer, initialGuideState);
  const [openTopic, setOpenTopic] = useState<string | null>(null);
  const [focusedTopicId, setFocusedTopicId] = useState<string | null>(null);
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied' | 'error'>('idle');
  const contentRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const listScroll = useRef(0);
  const lastSelection = useRef<string | null>(null);
  const returnTopicId = useRef<string | null>(null);
  const selectionVersion = useRef(0);
  const selected = [OPEN_STARTER, ...GUIDE_TOPICS.flatMap(t => t.situations)].find(s => s.id === state.selectedId);
  const focusedTopic = GUIDE_TOPICS.find(topic => topic.id === focusedTopicId);
  const activeTopic = selected
    ? GUIDE_TOPICS.find(topic => topic.situations.some(situation => situation.id === selected.id))
    : focusedTopic;
  const topicIndex = GUIDE_TOPICS.findIndex(topic => topic.id === activeTopic?.id);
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
    } else if (focusedTopicId) {
      if (viewport) viewport.scrollTop = 0;
      headingRef.current?.focus({ preventScroll: true });
    } else if (returnTopicId.current) {
      const button = contentRef.current?.querySelector<HTMLElement>(`[data-guide-topic="${returnTopicId.current}"] h2 button`);
      button?.focus({ preventScroll: true });
      button?.scrollIntoView({ block: 'nearest' });
      returnTopicId.current = null;
    }
  }, [selected, focusedTopicId]);

  function select(id: string) {
    const topic = GUIDE_TOPICS.find(item => item.situations.some(situation => situation.id === id));
    trackUsage({ screen: 'conversation-guide', action: 'guide.example', outcome: 'click', topic: topic?.id ?? 'open', example: id });
    setFocusedTopicId(topic?.id ?? null);
    if (topic) setOpenTopic(topic.id);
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

  function goToTopic(index: number) {
    const topic = GUIDE_TOPICS[index];
    if (!topic) return;
    trackUsage({ screen: 'conversation-guide', action: 'guide.topic', outcome: 'click', topic: topic.id });
    selectionVersion.current += 1;
    setCopyStatus('idle');
    lastSelection.current = null;
    listScroll.current = 0;
    setFocusedTopicId(topic.id);
    setOpenTopic(topic.id);
    dispatch({ type: 'back' });
  }

  function backToTopics() {
    selectionVersion.current += 1;
    lastSelection.current = null;
    returnTopicId.current = focusedTopicId;
    setFocusedTopicId(null);
    setCopyStatus('idle');
    dispatch({ type: 'back' });
  }

  async function copy() {
    if (!text.trim()) return;
    const usage = { screen: 'conversation-guide', action: 'guide.copy', topic: activeTopic?.id ?? 'open', example: selected?.id };
    const record = captureUsageScope();
    record({ ...usage, outcome: 'click' });
    const version = ++selectionVersion.current;
    try {
      await navigator.clipboard.writeText(text);
      record({ ...usage, outcome: 'success' });
      if (version === selectionVersion.current) setCopyStatus('copied');
    } catch {
      record({ ...usage, outcome: 'error' });
      if (version === selectionVersion.current) setCopyStatus('error');
    }
  }

  return (
    <StickyScreenLayout header={(
      <ScreenBackHeader pinned title="Как начать беседу" onBack={selected ? backToSituations : focusedTopic ? backToTopics : onBack}
        backLabel={selected ? 'К ситуациям' : focusedTopic ? 'К темам' : 'В контекст'} />
    )}>
      <div ref={contentRef}>{selected ? (
        <section aria-labelledby="guide-example-title" className="space-y-5">
          <button data-usage-id="ConversationGuideScreen.button.1" type="button" onClick={backToSituations} className={`text-sm ${theme.btnText} py-2`}>К ситуациям</button>
          <h2 ref={headingRef} tabIndex={-1} id="guide-example-title" className={`${theme.textPrimary} text-lg sm:text-xl font-light leading-relaxed break-words outline-none`}>{selected.label}</h2>
          <p className={`${theme.textSecondary} text-xs leading-relaxed`}>Можно изменить слова под себя.</p>
          <div>
            <label htmlFor="guide-draft" className="sr-only">Начало сообщения</label>
            <textarea id="guide-draft" rows={8} value={text}
              onChange={event => {
                selectionVersion.current += 1;
                setCopyStatus('idle');
                dispatch({ type: 'edit', text: event.target.value });
              }}
              className={`w-full min-h-[220px] rounded-2xl border p-4 resize-y text-base leading-relaxed ${theme.inputBg} ${theme.inputBorder} ${theme.inputBorderFocus} ${theme.inputText}`} />
          </div>
          <div className="flex flex-wrap gap-3">
            <button data-usage-id="manual.guide.copy" type="button" disabled={!text.trim()} onClick={() => void copy()} className={`${action} inline-flex items-center gap-2 disabled:opacity-40`}>
              {copyStatus === 'copied' ? <Check className="w-4 h-4" aria-hidden="true" /> : <Copy className="w-4 h-4" aria-hidden="true" />}Скопировать
            </button>
            <button data-usage-id="manual.guide.conversations" type="button" onClick={() => {
              trackUsage({ screen: 'conversation-guide', action: 'guide.conversations', outcome: 'click', topic: activeTopic?.id ?? 'open', example: selected?.id });
              onConversations();
            }} className={action}>К беседам</button>
          </div>
          <p role="status" aria-live="polite" className={`${theme.textSecondary} text-sm leading-relaxed`}>
            {copyStatus === 'copied' ? 'Текст скопирован. Можно вставить его в выбранную беседу.'
              : copyStatus === 'error' ? 'Не удалось скопировать. Выдели текст в поле и скопируй вручную.'
                : 'Ничего не отправится автоматически. Скопируй текст, затем выбери беседу и вставь его.'}
          </p>
        </section>
      ) : focusedTopic ? (
        <section data-guide-detail={focusedTopic.id} aria-labelledby="guide-topic-title" className="space-y-5">
          <button data-usage-id="ConversationGuideScreen.button.4" type="button" onClick={backToTopics} className={`text-sm ${theme.btnText} py-2`}>К темам</button>
          <h2 ref={headingRef} tabIndex={-1} id="guide-topic-title" className={`${theme.textPrimary} text-lg sm:text-xl font-light leading-relaxed outline-none`}>{focusedTopic.title}</h2>
          <p className={`${theme.textSecondary} text-sm leading-relaxed`}>{focusedTopic.subtitle}</p>
          <div className={`${card} p-2 space-y-1`}>
            {focusedTopic.situations.map(situation => (
              <button data-usage-id="manual.guide.example" key={situation.id} type="button" data-guide-situation={situation.id} onClick={() => select(situation.id)}
                className={`w-full text-left rounded-xl px-3 py-3 ${theme.surfaceHover} ${theme.textPrimary} text-sm font-light leading-relaxed`}>
                {situation.label}
              </button>
            ))}
          </div>
        </section>
      ) : (
        <div className="space-y-5">
          <p className={`${theme.textSecondary} text-sm leading-relaxed`}>Не обязательно сразу понимать, что с тобой происходит. Можно начать с одного случая, мысли или ощущения. Выбери то, что сейчас ближе, или напиши по-своему.</p>
          <button data-usage-id="manual.guide.example" type="button" data-guide-situation={OPEN_STARTER.id} onClick={() => select(OPEN_STARTER.id)} className={`${card} w-full text-left p-4 flex items-center gap-3 ${theme.surfaceHover}`}>
            <MessageCircle className={`w-5 h-5 shrink-0 ${theme.btnText}`} strokeWidth={1.5} aria-hidden="true" />
            <span className={`${theme.textPrimary} text-sm`}>{OPEN_STARTER.label}</span>
          </button>
          <div className="space-y-3">
            {GUIDE_TOPICS.map(topic => {
              const expanded = openTopic === topic.id;
              const Icon = TOPIC_ICONS[topic.id as keyof typeof TOPIC_ICONS];
              return (
                <section key={topic.id} data-guide-topic={topic.id} className={`${card} overflow-hidden transition-colors hover:border-[#c9a96e]/50 focus-within:border-[#c9a96e]/50`}>
                  <h2>
                    <button data-usage-id="manual.guide.topic" type="button" aria-expanded={expanded} aria-controls={`guide-topic-${topic.id}`}
                      onClick={() => {
                        trackUsage({ screen: 'conversation-guide', action: expanded ? 'guide.topic.close' : 'guide.topic', outcome: 'click', topic: topic.id });
                        setOpenTopic(expanded ? null : topic.id);
                      }}
                      className={`w-full p-4 text-left flex items-start gap-3 ${theme.surfaceHover} transition-colors`}>
                      <span className={`relative w-5 h-5 mt-0.5 shrink-0 ${theme.btnText}`} aria-hidden="true">
                        <Icon data-guide-icon className="w-5 h-5" strokeWidth={1.5} />
                        {topic.id === 'worries' && <Zap className={`absolute -right-1 -top-1 w-2.5 h-2.5 ${theme.btnText}`} strokeWidth={2} fill="currentColor" />}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className={`block ${theme.textPrimary} text-[15px] leading-snug`}>{topic.title}</span>{' '}
                        <span className={`block mt-1.5 ${theme.textSecondary} text-xs leading-relaxed`}>{topic.subtitle}</span>
                      </span>
                      <ChevronDown className={`w-4 h-4 mt-1 shrink-0 ${theme.textSecondary} transition-transform ${expanded ? 'rotate-180' : ''}`} aria-hidden="true" />
                    </button>
                  </h2>
                  {expanded && <div id={`guide-topic-${topic.id}`} className={`border-t ${theme.border} p-2 space-y-1`}>
                    {topic.situations.map(situation => (
                      <button data-usage-id="manual.guide.example" key={situation.id} type="button" data-guide-situation={situation.id} onClick={() => select(situation.id)}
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
      )}
      {(selected || focusedTopic) && (
        <nav aria-label="Переход между темами" className={`mt-6 pt-4 border-t ${theme.border}`}>
          <p className={`${theme.textSecondary} text-xs leading-relaxed mb-3`}>
            {activeTopic ? `Тема ${topicIndex + 1} из ${GUIDE_TOPICS.length} · ${activeTopic.title}` : 'Свободное начало'}
          </p>
          <div className="grid grid-cols-2 gap-3">
            <button data-usage-id="ConversationGuideScreen.button.9" type="button" disabled={topicIndex <= 0} onClick={() => goToTopic(topicIndex - 1)}
              className={`${action} text-left disabled:opacity-35`}>← Предыдущая тема</button>
            <button data-usage-id="ConversationGuideScreen.button.10" type="button" disabled={topicIndex >= GUIDE_TOPICS.length - 1} onClick={() => goToTopic(topicIndex + 1)}
              className={`${action} text-right disabled:opacity-35`}>Следующая тема →</button>
          </div>
        </nav>
      )}</div>
    </StickyScreenLayout>
  );
}

export function ConversationGuideScreen() {
  const { navigateBack, navigateTo } = useApp();
  return <ConversationGuideContent onBack={navigateBack} onConversations={() => navigateTo('main')} />;
}
