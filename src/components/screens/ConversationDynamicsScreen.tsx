import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Check, Lock, Pencil, X } from 'lucide-react';
import { ConfirmDeleteButton } from '../ConfirmDeleteButton';
import { MessageFeedback } from '../chat/MessageFeedback';
import { loadFeedback, type FeedbackState } from '../../lib/messageFeedback';
import { DYNAMICS_FEEDBACK_COPY, DYNAMICS_FEEDBACK_GROUP_LABEL } from '../../lib/dynamicsFeedbackDeps';
import { supabaseDynamicsFeedbackDeps } from '../../lib/dynamicsFeedbackClient';
import { ConversationHubNav } from '../ConversationHubNav';
import { LockedFeaturePanel } from '../LockedPanels';
import { PLANS } from '../../lib/plans';
import { UpgradeButton } from '../UpgradeButton';
import { FEATURE_UNAVAILABLE_TEXT, NOT_IN_PLAN_TEXT } from '../../lib/featureUnavailable';
import { ReviewCard } from '../ReviewCard';
import { SummaryText } from '../SummaryText';
import { useDeadlineReached } from '../../lib/useDeadlineReached';
import { MonthSummarySection } from '../MonthSummarySection';
import { supabaseMonthSummaryDeps } from '../../lib/monthSummary';
import { usePlan } from '../../context/PlanContext';
import { ConversationScopePicker } from '../ConversationScopePicker';
import { useAuth } from '../../context/AuthContext';
import {useConversationLease} from '../../context/ConversationLeaseContext';
import {readIfCurrent} from '../../lib/accessGeneration';
import {conversationClient} from '../../lib/conversationAccessBrowser';
import { useApp } from '../../context/AppContext';
import { useTheme } from '../../context/ThemeContext';
import {
  buildChangingView,
  buildRepeatingView,
  fetchRepeatingThemes,
  fetchLinkedMemoryPairs,
  fetchMessageActivityForConversation,
  type ConversationDynamicsData,
} from '../../lib/conversationDynamicsView';
import { DYNAMICS_COPY } from '../../lib/dynamicsCopy';
import { formatWeeklyPeriod } from '../../lib/dynamicsDates';
import { REFLECTION_COPY } from '../../lib/reflectionCopy';
import {
  deleteProgressEntry,
  fetchWeeklyDynamics,
  getWeeklyCooldownStatus,
  saveWeeklyDynamics,
  updateProgressEntry,
  type ProgressEntry,
  type WeeklyCooldownStatus,
} from '../../lib/progressDiary';
import { ScreenBackHeader, StickyScreenLayout } from '../layout';
import type { Conversation } from '../../types';

type ConvOption = Pick<Conversation, 'id' | 'title'>;

function formatNextAvailable(iso: string) {
  try {
    return new Date(iso).toLocaleDateString('ru-RU', {
      day: 'numeric',
      month: 'long',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

function WeeklyEntryCard({
  entry,
  busy,
  theme,
  defaultOpen,
  feedback,
  onSave,
  onDelete,
}: {
  entry: ProgressEntry;
  busy: boolean;
  theme: ReturnType<typeof useTheme>['theme'];
  defaultOpen?: boolean;
  /** The thumbs for this dynamics, shown under the text when the card is open. */
  feedback?: ReactNode;
  /** Not given for the newest review: it is neither edited nor deleted (a deleted one could be made again at once). */
  onSave?: (content: string) => void;
  onDelete?: () => void;
}) {
  const [open, setOpen] = useState(defaultOpen ?? false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(entry.content);

  return (
    <ReviewCard title={formatWeeklyPeriod(entry)} open={open} busy={busy} onToggle={() => setOpen((v) => !v)}>
      {editing && onSave ? (
        <div className="flex gap-2">
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            rows={6}
            className={`flex-1 rounded-lg border px-3 py-2 text-sm font-light resize-none ${theme.border} ${theme.surface} ${theme.textPrimary} bg-transparent leading-relaxed`}
          />
          <div className="flex flex-col gap-1 shrink-0">
            <button data-usage-id="ConversationDynamicsScreen.button.1"
              type="button"
              aria-label="Сохранить обзор"
              onClick={() => {
                onSave(draft);
                setEditing(false);
              }}
              className={`p-2 rounded-lg ${theme.surfaceHover}`}
            >
              <Check className={`w-4 h-4 ${theme.textSecondary}`} strokeWidth={1.5} />
            </button>
            <button data-usage-id="ConversationDynamicsScreen.button.2"
              type="button"
              aria-label="Отменить редактирование"
              onClick={() => {
                setDraft(entry.content);
                setEditing(false);
              }}
              className={`p-2 rounded-lg ${theme.surfaceHover}`}
            >
              <X className={`w-4 h-4 ${theme.textMuted}`} strokeWidth={1.5} />
            </button>
          </div>
        </div>
      ) : (
        <>
          <SummaryText content={entry.content} />
          {(onSave || onDelete) && (
            <div className="mt-2 flex justify-end gap-2">
              {onSave && (
                <button data-usage-id="ConversationDynamicsScreen.button.3"
                  type="button"
                  onClick={() => setEditing(true)}
                  className={`shrink-0 p-1.5 rounded-lg opacity-60 hover:opacity-100 ${theme.surfaceHover}`}
                  aria-label={REFLECTION_COPY.editAria}
                >
                  <Pencil className={`w-3.5 h-3.5 ${theme.textMuted}`} strokeWidth={1.5} />
                </button>
              )}
              {onDelete && <ConfirmDeleteButton theme={theme} onConfirm={onDelete} />}
            </div>
          )}
        </>
      )}
      {!editing && feedback ? <div className="mt-2">{feedback}</div> : null}
    </ReviewCard>
  );
}

export function ConversationDynamicsScreen() {
  const { user } = useAuth();
  const lease=useConversationLease();
  const {
    currentConversation,
    setCurrentConversation,
    conversations,
    setConversations,
    navigateBack,
    dynamicsReturnScreen,
  } = useApp();
  const { theme } = useTheme();
  const { has: planHas } = usePlan();
  const weeklyAllowed = planHas('conversationDynamics');
  const monthlyAllowed = planHas('monthSummary');
  const [period, setPeriod] = useState<'week' | 'month'>('week');

  const fromProfile = dynamicsReturnScreen === 'profile';
  const showHub = !fromProfile && !!currentConversation?.id;

  const [convOptions, setConvOptions] = useState<ConvOption[]>([]);
  const [selectedConvId, setSelectedConvId] = useState<string | null>(
    fromProfile ? null : (currentConversation?.id ?? null),
  );
  const [convsLoading, setConvsLoading] = useState(fromProfile);
  const [weeklies, setWeeklies] = useState<ProgressEntry[]>([]);
  const [dynamicsData, setDynamicsData] = useState<ConversationDynamicsData | null>(null);
  const [cooldown, setCooldown] = useState<WeeklyCooldownStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [weeklyBusy, setWeeklyBusy] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // A calm notice, not an alarm: the model is not available now, or the plan does not have the reflection (03.12.2026).
  const [notice, setNotice] = useState<{ text: string; upgrade: boolean } | null>(null);
  const loadGeneration = useRef(0);
  const [loadedConvId, setLoadedConvId] = useState<string | null>(null);
  const conversationsRef = useRef(conversations);
  const selectedConvIdRef = useRef(selectedConvId);
  const currentConversationIdRef = useRef(currentConversation?.id);
  conversationsRef.current = conversations;
  selectedConvIdRef.current = selectedConvId;
  currentConversationIdRef.current = currentConversation?.id;

  const convId = fromProfile ? selectedConvId : currentConversation?.id;
  const convTitle =
    conversations.find((c) => c.id === convId)?.title ?? currentConversation?.title;

  useEffect(() => {
    if(!fromProfile||!user)return;
    let active=true;
    const isCurrent=()=>active&&lease?.isCurrent()!==false;
    setConvsLoading(true);
    void readIfCurrent(()=>conversationClient.list(user.id),isCurrent).then(rows=>{
      if(!rows||!isCurrent())return;
      setConversations(rows);
      const list=rows.filter(row=>row.user_id===user.id&&row.can_read===true);
      setConvOptions(list.map(c=>({id:c.id,title:c.title||'Без названия'})));
      const wanted=selectedConvIdRef.current??currentConversationIdRef.current;
      const initial=list.some(c=>c.id===wanted)?wanted:list[0]?.id??null;
      if(initial){
        setSelectedConvId(initial);
        const conv=list.find(c=>c.id===initial);
        if(conv&&isCurrent())setCurrentConversation(conv);
      }
      setConvsLoading(false);
    }).catch(()=>{if(isCurrent())setConvsLoading(false);});
    return()=>{active=false;};
  },[fromProfile,setConversations,setCurrentConversation,user,lease]);

  const load = useCallback(async () => {
    const generation = ++loadGeneration.current;
    if (!user || !convId || !weeklyAllowed) {
      setLoading(false);
      setWeeklies([]);
      setDynamicsData(null);
      setCooldown(null);
      return;
    }
    setLoading(true);
    setWeeklies([]);
    setDynamicsData(null);
    setCooldown(null);
    setError(null);
    try {
      const [weeklyRows, repeatingThemes, linkedPairs, activity, cd] = await Promise.all([
        fetchWeeklyDynamics(user.id, convId),
        fetchRepeatingThemes(convId),
        fetchLinkedMemoryPairs(convId),
        fetchMessageActivityForConversation(convId),
        getWeeklyCooldownStatus(convId),
      ]);
      if (generation !== loadGeneration.current) return;
      setWeeklies(weeklyRows);
      setCooldown(cd);
      setDynamicsData({
        repeatingThemes,
        weeklies: weeklyRows,
        linkedPairs,
        messageActivity: activity,
      });
    } catch {
      if (generation === loadGeneration.current) setError('Не удалось загрузить динамику.');
    } finally {
      if (generation === loadGeneration.current) {
        setLoading(false);
        setLoadedConvId(convId);
      }
    }
  }, [user, convId, weeklyAllowed]);

  useEffect(() => {
    void load();
    return () => { loadGeneration.current += 1; };
  }, [load]);

  const changing = useMemo(
    () => (dynamicsData ? buildChangingView(dynamicsData) : null),
    [dynamicsData],
  );
  const repeating = useMemo(
    () => (dynamicsData ? buildRepeatingView(dynamicsData) : []),
    [dynamicsData],
  );

  // Thumbs under every weekly dynamics (table dynamics_feedback, migration 096). The marks already given are read again after a
  // reload; a failed read just leaves the thumbs unmarked.
  const [feedbackMarks, setFeedbackMarks] = useState<Record<string, FeedbackState>>({});
  useEffect(() => {
    const ids = weeklies.map((entry) => entry.id);
    if (ids.length === 0) return;
    let cancelled = false;
    void loadFeedback(supabaseDynamicsFeedbackDeps, ids).then((found) => {
      if (!cancelled && Object.keys(found).length > 0) setFeedbackMarks((prev) => ({ ...found, ...prev }));
    });
    return () => {
      cancelled = true;
    };
  }, [weeklies]);

  function dynamicsThumbs(entry: ProgressEntry) {
    if (!convId) return null;
    return (
      <MessageFeedback
        conversationId={convId}
        messageId={entry.id}
        state={feedbackMarks[entry.id] ?? null}
        onChange={(next) =>
          setFeedbackMarks((prev) => {
            const marks = { ...prev };
            if (next) marks[entry.id] = next;
            else delete marks[entry.id];
            return marks;
          })
        }
        deps={supabaseDynamicsFeedbackDeps}
        theme={theme}
        copy={DYNAMICS_FEEDBACK_COPY}
        groupLabel={DYNAMICS_FEEDBACK_GROUP_LABEL}
      />
    );
  }

  async function handleWeekly() {
    if (!user || !convId || !weeklyAllowed) return;
    setWeeklyBusy(true);
    setError(null);
    setNotice(null);
    const result = await saveWeeklyDynamics(user.id, convId, convTitle);
    if (result.ok) {
      await load();
    } else if (result.reason === 'unavailable') {
      setNotice({ text: FEATURE_UNAVAILABLE_TEXT, upgrade: false });
    } else if (result.reason === 'not_in_plan') {
      setNotice({ text: NOT_IN_PLAN_TEXT, upgrade: true });
    } else if (result.reason === 'cooldown') {
      setError(
        `${REFLECTION_COPY.weeklyCooldown}: ${formatNextAvailable(result.nextAvailableAt ?? '')}`,
      );
      const cd = await getWeeklyCooldownStatus(convId);
      setCooldown(cd);
    } else {
      setError('Не удалось создать динамику. Попробуйте чуть позже.');
    }
    setWeeklyBusy(false);
  }

  async function handleUpdateWeekly(id: string, content: string) {
    setBusyId(id);
    const updated = await updateProgressEntry(id, content);
    if (updated) {
      setWeeklies((prev) => prev.map((e) => (e.id === id ? updated : e)));
      await load();
    } else {
      setError('Не удалось сохранить изменения.');
    }
    setBusyId(null);
  }

  async function handleDeleteWeekly(id: string) {
    setBusyId(id);
    const ok = await deleteProgressEntry(id);
    if (ok) {
      if (convId) setCooldown(await getWeeklyCooldownStatus(convId));
      await load();
    }
    setBusyId(null);
  }

  const deadlineReached = useDeadlineReached(cooldown?.nextAvailableAt);
  if (!user) return null;

  const weeklyWaiting = cooldown !== null && !cooldown.canCreate && !deadlineReached;
  const weeklyDisabled = weeklyBusy || weeklyWaiting;
  const backLabel = dynamicsReturnScreen === 'chat' ? 'К беседе' : 'В контекст';

  const activeAllowed = period === 'week' ? weeklyAllowed : monthlyAllowed;
  return (
    <StickyScreenLayout header={<ScreenBackHeader pinned onBack={() => navigateBack()}
      title="Динамика" backLabel={backLabel} subtitle={!fromProfile ? convTitle : undefined} />}>
      <ConversationHubNav active="dynamics" show={showHub} />
      {fromProfile && <div className="mb-5">
        {convsLoading ? <p className={`${theme.textMuted} text-sm`}>Загружаю беседы…</p> :
          <ConversationScopePicker plain options={convOptions} selectedId={selectedConvId} onSelect={(id) => {
            setSelectedConvId(id);
            const conv = conversations.find((c) => c.id === id);
            if (conv) setCurrentConversation(conv);
          }} />}
      </div>}
      <nav aria-label="Период обзора" className={`mb-6 flex border-b ${theme.border}`}>
        {(['week', 'month'] as const).map((value) => {
          const allowed = value === 'week' ? weeklyAllowed : monthlyAllowed;
          return <button data-usage-id="ConversationDynamicsScreen.button.4" key={value} type="button" aria-pressed={period === value}
            aria-label={`${value === 'week' ? 'Неделя' : 'Месяц'}${allowed ? '' : ' — закрыто по тарифу'}`}
            onClick={() => setPeriod(value)}
            className={`flex flex-1 items-center justify-center gap-2 border-b-2 py-3 text-sm ${period === value ? `${theme.textPrimary} border-current` : `${theme.textSecondary} border-transparent`}`}>
            {value === 'week' ? 'Неделя' : 'Месяц'}{!allowed && <Lock aria-hidden="true" className="h-3.5 w-3.5" />}
          </button>;
        })}
      </nav>
      {!activeAllowed ? <LockedFeaturePanel
        title={period === 'week' ? 'Обзор недели' : 'Обзор месяца'}
        hint={period === 'week' ? `Обзор недели доступен на тарифах «${PLANS.basic.label}» и «${PLANS.premium.label}».` : `Обзор месяца доступен на тарифе «${PLANS.premium.label}».`} /> :
        !convId ? <p className={`${theme.textMuted} text-sm`}>Выберите беседу.</p> :
        period === 'month' ? <MonthSummarySection key={convId} userId={user.id} conversationId={convId} deps={supabaseMonthSummaryDeps} /> :
        loading || loadedConvId !== convId ? <p className={`${theme.textMuted} text-sm`}>{DYNAMICS_COPY.loading}</p> :
        <div className="pb-6">
          {error && <p role="alert" className="mb-4 text-sm text-red-400">{error}</p>}
          {notice && <div role="status" className="mb-4">
            <p className={`text-sm leading-relaxed ${theme.textSecondary}`}>{notice.text}</p>
            {notice.upgrade && <div className="mt-3"><UpgradeButton /></div>}
          </div>}
          <section>
            <button data-usage-id="ConversationDynamicsScreen.button.5" type="button" disabled={weeklyDisabled} data-tour="dynamics-create"
              onClick={() => void handleWeekly()}
              className={`mb-6 w-full rounded-lg border px-4 py-3 text-sm disabled:cursor-default ${theme.btnBg} ${theme.btnBorder} ${weeklyDisabled ? theme.textSecondary : theme.btnText}`}>
              {weeklyBusy ? 'Готовлю динамику…' : weeklyWaiting && cooldown?.nextAvailableAt
                ? `Динамика недели · доступна ${formatNextAvailable(cooldown.nextAvailableAt)}`
                : 'Создать динамику недели'}
            </button>
            <div className="mb-4"><h2 className={`text-base ${theme.textPrimary}`}>Взгляд StaySee на неделю</h2>
              {!weeklies.length && <p className={`mt-1 text-xs ${theme.textSecondary}`}>Последние 7 дней этой беседы</p>}
            </div>
            {weeklies.length ? <div className="space-y-3">{weeklies.map((entry, index) => <WeeklyEntryCard
              key={entry.id} entry={entry} busy={busyId === entry.id} theme={theme} defaultOpen={index === 0}
              feedback={dynamicsThumbs(entry)}
              {...(index > 0 ? {
                onSave: (content: string) => void handleUpdateWeekly(entry.id, content),
                onDelete: () => void handleDeleteWeekly(entry.id),
              } : {})} />)}</div> :
              <p className={`text-sm leading-relaxed ${theme.textSecondary}`}>Здесь появится обзор: что было важным в разговоре и что изменилось за неделю.</p>}
          </section>
          {(changing?.newItems.length || repeating.length) ? <div className={`mt-7 space-y-6 border-t pt-5 ${theme.border}`}>
            {!!changing?.newItems.length && <section><h3 className={`mb-3 text-sm ${theme.textPrimary}`}>Что изменилось</h3>
              <ul className="space-y-4">{changing.newItems.map((text, i) => <li key={`${i}-${text}`} className="space-y-1 text-sm leading-relaxed">
                <p className={theme.textSecondary}><span className="mr-2 text-xs">Было</span>{changing.fadedItems[i]}</p>
                <p className={theme.textPrimary}><span className={`mr-2 text-xs ${theme.textSecondary}`}>Стало</span>{text}</p>
              </li>)}</ul>
            </section>}
            {!!repeating.length && <section><h3 className={`mb-2 text-sm ${theme.textPrimary}`}>Повторяющиеся темы</h3>
              <ul className={`list-disc space-y-2 pl-4 text-sm leading-relaxed ${theme.textSecondary}`}>{repeating.map(item => <li key={item.text}>{item.displayText}</li>)}</ul>
            </section>}
          </div> : <p className={`mt-6 text-xs ${theme.textSecondary}`}>Для наблюдений об изменениях пока мало данных.</p>}
          {changing?.activityText && <p className={`mt-5 text-xs leading-relaxed ${theme.textSecondary}`}>{changing.activityText}</p>}
        </div>}
    </StickyScreenLayout>
  );
}
