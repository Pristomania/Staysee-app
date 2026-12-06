import { CopyMessageButton } from '../chat/CopyMessageButton';
import { TypingIndicator } from '../chat/TypingIndicator';
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useCallback,
  useMemo,
  type ChangeEvent,
} from 'react';
import { useAuth } from '../../context/AuthContext';
import { useApp } from '../../context/AppContext';
import { useTheme } from '../../context/ThemeContext';
import { supabase } from '../../lib/supabase';
import { getImagesCapability, isAiRequestAborted, isAiSendSuccess, reportSpendLimit, cancelAiTurn, sendAiMessage } from '../../lib/ai/client';
import { QUEUE_NOTICE, resolveTurnId, standingOfTurn, waitForSavedTurn, watchQueue, type PendingTurn } from '../../lib/chatTurn';
import { buildClientTimeGap } from '../../lib/timeGap';
import { Send, Square, X, Brain, Feather, Activity, Search, ChevronUp, ChevronDown, Shield, Mic, Plus, Lock, Volume2, User, Image as ImageIcon } from 'lucide-react';
import { formatMessageTime } from '../../lib/formatMessageTime';
import { findMatchingMessageIds } from '../../lib/chatInDialogSearch';
import { REFLECTION_COPY } from '../../lib/reflectionCopy';
import { DYNAMICS_COPY } from '../../lib/dynamicsCopy';
import { DynamicsReadyIndicator } from '../DynamicsReadyBell';
import { useDynamicsReady } from '../../hooks/useDynamicsReady';
import { EmergencyHelpButton } from '../EmergencyHelpButton';
import { MobileChatActions } from '../chat/MobileChatActions';
import { InterfaceSizePicker } from '../InterfaceSizePicker';
import type { Message } from '../../types';
import { dedupeMessages, mergeFetchedWithPending } from '../../lib/messages';
import {
  deleteChatMessage,
  fetchMessagesBefore,
  fetchRecentMessages,
  fetchTurnMessages,
  fetchWaitingTurn,
  insertChatMessage,
} from '../../lib/chatMessages';
import { contextBodyTextClass, LAYOUT_CONTAINER_CLASS } from '../layout';
import {
  buildRevealSteps,
  prepareAiDisplayText,
  renderAiMessageBody,
  shouldAnimateReveal,
} from '../../lib/aiMessageFormat';
import { takeMemorySnapshot, waitForRememberedItem } from '../../lib/rememberConfirmation';
import {
  CAPTURE_NUDGE_COPY,
  detectAiNotesNudge,
  detectUserCaptureIntent,
  notesDraftFromContext,
  nudgeDedupeKey,
  resolveMemoryPayloadFromChat,
  type NotesCaptureSource,
} from '../../lib/chatCaptureTriggers';
import type { SelfNoteKind } from '../../lib/reflectionCopy';
import { messagesForConversation } from '../../lib/chatNavigation';
import {
  collectOlderMessageHistory,
  shouldLoadFullHistoryForSearch,
} from '../../lib/chatHistoryPagination';
import {
  isPrivacyNoticeAccepted,
  markPrivacyNoticeAccepted,
} from '../../lib/privacyNotice';
import { conversationAwaitsFirstWords, titleFromWords, titleToGiveOnOpen } from '../../lib/conversationNaming';
import { resizeChatComposer } from '../../lib/chatComposerLayout';
import { useVoiceDictation } from '../../hooks/useVoiceDictation';
import { useCloudVoice } from '../../hooks/useCloudVoice';
import { ListenButton } from '../chat/ListenButton';
import { trackUsage,startUsageOperation } from '../../lib/productUsage/runtime';
import { VoiceDictationBar } from '../chat/VoiceDictationBar';
import { VoiceDownloadConsent } from '../chat/VoiceDownloadConsent';
import { VoiceFirstListenCard } from '../chat/VoiceFirstListenCard';
import { VoiceChoiceSheet } from '../chat/VoiceChoiceSheet';
import { VOICE_PAUSED_TEXT } from '../../lib/voice/voiceMinutes';
import { DEFAULT_VOICE_ID } from '../../lib/voiceCatalog';
import { VOICE_CHOICE_COPY } from '../../lib/voice/voiceChoiceView';
import { VoicePreparingBar } from '../chat/VoicePreparingBar';
import { usePlan } from '../../context/PlanContext';
import {useConversationLease} from '../../context/ConversationLeaseContext';
import {conversationClient} from '../../lib/conversationAccessBrowser';
import {readIfCurrent,commitIfCurrent,requirePersistedTurn} from '../../lib/accessGeneration';
import { usePaywall } from '../../context/PaywallContext';
import { LowMessagesNotice } from '../LowMessagesNotice';
import { TrialReportCard } from '../TrialReportCard';
import { ChatReportCard } from '../ChatReportCard';
import { chatReport } from '../../lib/chatReport';
import { supabaseTrialReportDeps } from '../../lib/monthSummary';
import { freeIsOver, isLastFreeMessage, TRIAL_REPORT_COPY } from '../../lib/trialReportView';
import { FreeEndPlate } from '../FreeEndPlate';
import { ShortMessageNotice } from '../chat/ShortMessageNotice';
import { useShortMessageGate } from '../../hooks/useShortMessageGate';
import { exhaustedReply } from '../../lib/messageCounter';
import { setAppBusy } from '../../lib/appBusy';
import {
  formatVoicePackageSize,
  voiceDictationErrorCopy,
} from '../../lib/voiceDictationContract';
import { VOICE_MODEL_TOTAL_BYTES } from '../../lib/voiceModelCache';
import { voiceDownloadDecision } from '../../lib/voiceDownloadConsent';
import {
  canStartVoiceDictation,
  shouldStopVoiceDictation,
  voiceComposerMode,
} from '../../lib/chatVoiceIntegration';
import { MAX_MESSAGE_CHARS, messageLengthHint, messageLengthState } from '../../lib/messageLimits';
import { messageCharsLimit } from '../../lib/plans';
import { useInputKind } from '../../hooks/useInputKind';
import { fetchAttachmentUsage } from '../../lib/attachmentUsage';
import { SupportReport, type SupportReportState } from '../chat/SupportReport';
import { VoiceMinutesNotice } from '../chat/VoiceMinutesNotice';
import { reportOverLimit, shouldReportOverLimit } from '../../lib/overLimitReport';
import { FileTextError, fileProblemMessage, messageFromFileText, readFileAsText } from '../../lib/fileText';
import {
  checkImageBeforeReading,
  IMAGE_MAX_COUNT,
  ImageAttachmentError,
  imageProblemMessage,
  isImageFile,
  prepareImageFile,
  type PreparedImage,
} from '../../lib/imageAttachment';
import { splitPhotoBlocks } from '../../lib/photoBlocks';
import { IMAGES_NOTICE_TEXT, recordImagesConsent } from '../../lib/imagesConsent';
import { markImagesConsentGiven } from '../../lib/ai/imageCapability';
import { ImagesConsentCard } from '../chat/ImagesConsentCard';
import { MessageFeedback } from '../chat/MessageFeedback';
import { canMarkMessage, loadFeedback, type FeedbackState } from '../../lib/messageFeedback';
import { supabaseFeedbackDeps } from '../../lib/messageFeedbackDeps';

export const GREETING = 'О чём сегодня хочется поговорить?';

// ── Guided prompt categories ─────────────────────────────────────────────────

const GUIDED_CATEGORIES = [
  { label: 'Выговориться', phrase: 'Мне нужно просто выговориться. Я начну как получится.' },
  { label: 'Разобраться', phrase: 'Помоги мне разобраться, что на самом деле происходит.' },
  { label: 'Найти следующий шаг', phrase: 'Я хочу понять, какой маленький шаг могу сделать сейчас.' },
  { label: 'Поделиться хорошим', phrase: 'Хочу поделиться тем, что у меня получилось.' },
];

// ── Helpers ──────────────────────────────────────────────────────────────────

const SCROLL_BOTTOM_THRESHOLD = 80;
const SCROLL_TOP_THRESHOLD = 120;
/** Opening a long conversation only fetches its most recent messages --
 * older ones load on scroll-up (loadOlderMessages) or all at once when
 * in-dialog search needs the full history (loadAllHistoryForSearch). */
const MESSAGE_PAGE_SIZE = 100;

function computeInitialDelay(fullText: string): number {
  const len = fullText.length;
  if (len < 80) return 520 + Math.random() * 120;
  if (len < 220) return 720 + Math.random() * 200;
  return 900 + Math.random() * 280;
}

function computeChunkPause(chunk: string): number {
  const trimmed = chunk.trim();
  if (/[?…]$/.test(trimmed)) return 280 + Math.random() * 100;
  if (/[.!]$/.test(trimmed)) return 200 + Math.random() * 90;
  return 150 + Math.random() * 70;
}

interface StreamState {
  isStreaming: boolean;
  streamingId: string | null;
  revealedText: string;
}

const EMPTY_STREAM: StreamState = {
  isStreaming: false,
  streamingId: null,
  revealedText: '',
};

// ── Main component ────────────────────────────────────────────────────────────

export function ChatScreen() {
  const { user } = useAuth();
  const {
    currentConversation,
    currentScreen,
    messages: appMessages,
    setCurrentScreen,
    navigateTo,
    navigateBack,
    setCurrentConversation,
    setMessages,
    setNotesCaptureLaunch,
  } = useApp();
  const { theme, interfaceSize } = useTheme();
  const { has, tier, counter, refresh: refreshPlan } = usePlan();
  const { openPaywall } = usePaywall();
  const lease=useConversationLease();

  const [inputValue, setInputValue] = useState(()=>currentConversation?lease?.getDraft(currentConversation.id)??'':'');
  useEffect(()=>{if(currentConversation)lease?.setDraft(currentConversation.id,inputValue);},[lease,currentConversation?.id,inputValue]);
  // How long a message may be depends on the plan and on how it came to be; a longer text is not sent.
  const { kind: inputKind, mark: markInputKind } = useInputKind(currentConversation?.id ?? '', inputValue);
  const lengthState = messageLengthState(inputValue, counter ? messageCharsLimit(tier, inputKind, counter.unlimited) : MAX_MESSAGE_CHARS);
  /** «Это 4-й файл из 10 в этом месяце», while the box holds the file. */
  const [fileNote, setFileNote] = useState<string | null>(null);
  const [supportReport, setSupportReport] = useState<SupportReportState>('none');
  // Each time the text goes over the maximum, its length (never the text) is reported once, so that over
  // time we can see whether people need a longer limit.
  const wasTooLongRef = useRef(false);
  useEffect(() => {
    if (shouldReportOverLimit(wasTooLongRef.current, lengthState.tooLong)) {
      void reportOverLimit(lengthState.length);
    }
    wasTooLongRef.current = lengthState.tooLong;
  }, [lengthState.tooLong, lengthState.length]);
  const [sending, setSending] = useState(false);
  const [loading, setLoading] = useState(true);
  /** Per-room message list — source of truth for the active chat. */
  const [roomMessages, setRoomMessages] = useState<Message[]>([]);
  const [isNewRoom, setIsNewRoom] = useState(false);
  const [guidedOpen, setGuidedOpen] = useState(false);
  const [privacyNoticeAccepted, setPrivacyNoticeAccepted] = useState(false);
  const [stream, setStream] = useState<StreamState>(EMPTY_STREAM);
  const [captureNudge, setCaptureNudge] = useState<{
    kind: 'notes';
    snippet: string;
    source: NotesCaptureSource;
  } | { kind: 'memory_saved'; snippet: string } | null>(null);
  /** Space below last message so tail is not hidden under the composer. */
  const [composerPadPx, setComposerPadPx] = useState(128);
  /** True once we know there's older history this conversation's initial
   * page didn't load -- see MESSAGE_PAGE_SIZE. */
  const [hasMoreHistory, setHasMoreHistory] = useState(false);
  const [loadingMoreHistory, setLoadingMoreHistory] = useState(false);
  /** Mirrors loadingMoreHistory synchronously -- rapid scroll events near
   * the top can fire loadOlderMessages several times before React commits
   * the state update, and a stale closure would pass the state check on
   * every one of them. The ref is set/cleared immediately, so only the
   * first call proceeds. */
  const loadingMoreHistoryRef = useRef(false);
  /** Set right before prepending older messages so the scroll-restore
   * layout effect knows to keep the reading position stable. */
  const pendingScrollAdjustRef = useRef<{ scrollHeight: number; scrollTop: number } | null>(null);

  const messagesScrollRef = useRef<HTMLDivElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const lastCaptureNudgeKeyRef = useRef<string | null>(null);
  const captureNudgeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const inputBarRef = useRef<HTMLDivElement>(null);
  const streamTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const streamActiveRef = useRef(false);
  /** When true, keep the thread tail visible; false if user scrolled up to read history. */
  const scrollFollowRef = useRef(true);
  const programmaticScrollRef = useRef(false);
  const chatScrollInitRef = useRef<string | null>(null);
  const sendLockRef = useRef(false);
  const abortControllerRef = useRef<AbortController | null>(null);
  const sendUsageRef = useRef<ReturnType<typeof startUsageOperation>|null>(null);
  const generationEpochRef = useRef(0);
  const [sendError, setSendError] = useState<string | null>(null);
  const cloudVoice = useCloudVoice(user?.id ?? null, currentConversation?.id ?? null);
  const voice = useVoiceDictation({
    disabled: sending,
    draft: inputValue,
    onDraftChange: (value: string) => {
      if (value.trim().length > inputValue.trim().length) markInputKind('dictated');
      setInputValue(value);
    },
    conversationId: currentConversation?.id ?? null,
    server: cloudVoice.dictation,
  });
  const [voiceConsentOpen, setVoiceConsentOpen] = useState(false);
  // The voice of Stacy is the conversation's own (owner, 03.12.2026): asked at the first «Слушать» («Выбрать» opens the list, «Отложить» keeps
  // the main voice), changed any time from the menu of the conversation; the plans that cannot choose see the item with a lock and the offer.
  const [voiceSheetOpen, setVoiceSheetOpen] = useState(false);
  const [firstListenFor, setFirstListenFor] = useState<string | null>(null);
  useEffect(() => {
    setVoiceSheetOpen(false);
    setFirstListenFor(null);
  }, [currentConversation?.id]);
  const closeVoiceSheet = useCallback(() => setVoiceSheetOpen(false), []);
  // The money of the voice is spent before its minutes (migration 158): «Сообщить в поддержку» is offered, the same button as at the spending ceiling.
  useEffect(() => {
    if (cloudVoice.paused) setSupportReport((state) => (state === 'none' ? 'offer' : state));
  }, [cloudVoice.paused]);
  const voiceMenu = cloudVoice.voice.kind === 'hidden' ? undefined : { locked: cloudVoice.voice.kind === 'locked', onOpen: () => setVoiceSheetOpen(true) };
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeMatchIndex, setActiveMatchIndex] = useState(0);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const pendingDraftRef = useRef('');
  const pendingKindRef = useRef(inputKind);
  /** Stable turn id for submit + retry until success or Stop. */
  const pendingTurnRef = useRef<PendingTurn | null>(null);
  /** The sent message waits for its turn on the server. */
  const [queued, setQueued] = useState(false);
  // Pictures: who may attach them, what is attached, what is on its way (to give back if sending is stopped).
  // Whether the server lets this person attach pictures (asked once per visit); until it answers, no button.
  const [imagesEnabled, setImagesEnabled] = useState(false);
  // Whether the person already gave the picture consent; the notice is shown before the first picture only.
  const [imagesConsent, setImagesConsent] = useState(true);
  const [imagesConsentOpen, setImagesConsentOpen] = useState(false);
  const pendingImageFilesRef = useRef<File[] | null>(null);
  useEffect(() => {
    if (!user?.id) {
      setImagesEnabled(false);
      return;
    }
    let cancelled = false;
    void getImagesCapability(user.id).then((capability) => {
      if (cancelled) return;
      setImagesEnabled(capability.allowed);
      setImagesConsent(capability.consent);
    });
    return () => {
      cancelled = true;
    };
  }, [user?.id]);
  const [attachedImages, setAttachedImages] = useState<PreparedImage[]>([]);
  const [imagePreparing, setImagePreparing] = useState(false);
  const pendingImagesRef = useRef<PreparedImage[]>([]);
  // Small previews kept for this visit only, by message id; after a reload the chat shows the description card.
  const photoPreviewsRef = useRef(new Map<string, string[]>());
  function removeImage(id: string) {
    setAttachedImages((current) => current.filter((image) => image.id !== id));
  }
  /** DB ids for the in-flight turn — rolled back on Stop after persist. */
  const persistedTurnRef = useRef<{ userId?: string; aiId?: string } | null>(null);
  const activeConvIdRef = useRef<string | null>(null);
  const currentConversationRef = useRef(currentConversation);
  /** Conversations already looked at for a missing name during this visit: each is tried once. */
  const namedOnOpenRef = useRef<Set<string>>(new Set());
  const roomMessagesRef = useRef<Message[]>([]);
  const appMessagesRef = useRef(appMessages);
  currentConversationRef.current = currentConversation;
  roomMessagesRef.current = roomMessages;
  appMessagesRef.current = appMessages;
  streamActiveRef.current = stream.isStreaming;

  const applyMessages = useCallback((next: Message[]) => {
    if(lease?.isCurrent()===false)return;
    const deduped = dedupeMessages(next);
    roomMessagesRef.current = deduped;
    setRoomMessages(deduped);
    setMessages(deduped);
  }, [setMessages,lease]);

  const patchMessages = useCallback((fn: (prev: Message[]) => Message[]) => {
    applyMessages(fn(roomMessagesRef.current));
  }, [applyMessages]);

  const syncMessagesToApp = useCallback(() => {
    applyMessages(roomMessagesRef.current);
  }, [applyMessages]);

  const leaveChatFor = useCallback(
    (screen: 'conversation-notes' | 'memory' | 'conversation-dynamics' | 'profile') => {
      if(lease?.isCurrent()!==false)syncMessagesToApp();
      navigateTo(screen, {
        notesReturnScreen: 'chat',
        memoryReturnScreen: 'chat',
        dynamicsReturnScreen: 'chat',
        conversation: currentConversation,
      });
    },
    [syncMessagesToApp, navigateTo, currentConversation],
  );

  const isEmptyConversation = isNewRoom && roomMessages.length <= 1 && roomMessages[0]?.id === 'greeting';

  const showPrivacyNotice =
    isEmptyConversation &&
    !!currentConversation?.id &&
    !privacyNoticeAccepted &&
    !sending;

  const handleAcceptPrivacyNotice = useCallback(() => {
    if (!user?.id || !currentConversation?.id) return;
    markPrivacyNoticeAccepted({
      userId: user.id,
      conversationId: currentConversation.id,
    });
    setPrivacyNoticeAccepted(true);
  }, [user?.id, currentConversation?.id]);

  // ── Scroll — messages live in their own pane (not window) ─────────────────────

  const scrollToBottom = useCallback(() => {
    if (!scrollFollowRef.current) return;
    const el = messagesScrollRef.current;
    if (!el) return;
    programmaticScrollRef.current = true;
    el.scrollTop = el.scrollHeight;
    window.setTimeout(() => { programmaticScrollRef.current = false; }, 48);
  }, []);

  const followTailAfterPaint = useCallback(() => {
    requestAnimationFrame(() => scrollToBottom());
  }, [scrollToBottom]);

  /** Before first paint when opening a room — avoids a visible jump from top to bottom. */
  const snapScrollToBottom = useCallback(() => {
    const el = messagesScrollRef.current;
    if (!el) return;
    programmaticScrollRef.current = true;
    el.scrollTop = el.scrollHeight;
    window.setTimeout(() => { programmaticScrollRef.current = false; }, 60);
  }, []);

  const isNearBottom = useCallback(() => {
    const el = messagesScrollRef.current;
    if (!el) return true;
    return el.scrollHeight - el.scrollTop - el.clientHeight <= SCROLL_BOTTOM_THRESHOLD;
  }, []);

  function oldestLoadedRealMessage(): Message | undefined {
    return roomMessagesRef.current.find(
      (m) => m.id !== 'greeting' && !m.id.startsWith('temp-') && !m.id.startsWith('stream-'),
    );
  }

  /** One older page on scroll-to-top -- keeps the visible reading position
   * stable via the scroll-restore layout effect below. */
  const loadOlderMessages = useCallback(async () => {
    if (loadingMoreHistoryRef.current || !hasMoreHistory) return;
    const convId = activeConvIdRef.current;
    const oldest = oldestLoadedRealMessage();
    if (!convId || !oldest) return;

    loadingMoreHistoryRef.current = true;
    setLoadingMoreHistory(true);
    const el = messagesScrollRef.current;
    if (el) {
      pendingScrollAdjustRef.current = { scrollHeight: el.scrollHeight, scrollTop: el.scrollTop };
    }

    const result=await readIfCurrent(()=>fetchMessagesBefore(convId,oldest.created_at,MESSAGE_PAGE_SIZE),()=>activeConvIdRef.current===convId&&lease?.isCurrent()!==false);
    if(!result)return;
    const {messages:older,reachedLimit,error}=result;

    if (activeConvIdRef.current !== convId) {
      loadingMoreHistoryRef.current = false;
      setLoadingMoreHistory(false);
      return;
    }
    if (error) {
      pendingScrollAdjustRef.current = null;
      loadingMoreHistoryRef.current = false;
      setLoadingMoreHistory(false);
      return;
    }

    setHasMoreHistory(reachedLimit);
    if (older.length > 0) {
      patchMessages((prev) => [...older, ...prev]);
    } else {
      pendingScrollAdjustRef.current = null;
    }
    loadingMoreHistoryRef.current = false;
    setLoadingMoreHistory(false);
  }, [hasMoreHistory, patchMessages,lease]);

  /** In-dialog search filters whatever is already loaded (see
   * findMatchingMessageIds) -- a paginated open must not let it silently
   * miss older messages, so opening search loads everything still missing
   * in one background call instead of waiting for scroll-driven pages. */
  const loadAllHistoryForSearch = useCallback(async () => {
    if (loadingMoreHistoryRef.current || !hasMoreHistory) return;
    const convId = activeConvIdRef.current;
    const oldest = oldestLoadedRealMessage();
    if (!convId || !oldest) return;

    loadingMoreHistoryRef.current = true;
    setLoadingMoreHistory(true);
    const result=await readIfCurrent(()=>collectOlderMessageHistory(
      oldest.created_at,
      MESSAGE_PAGE_SIZE,
      (beforeIso, limit) => activeConvIdRef.current===convId&&lease?.isCurrent()!==false?fetchMessagesBefore(convId,beforeIso,limit):Promise.resolve({messages:[],reachedLimit:false,error:'access_changed'}),
    ),()=>activeConvIdRef.current===convId&&lease?.isCurrent()!==false);
    if(!result)return;
    const {messages:older,error}=result;

    if (activeConvIdRef.current !== convId) {
      loadingMoreHistoryRef.current = false;
      setLoadingMoreHistory(false);
      return;
    }
    if (error) {
      loadingMoreHistoryRef.current = false;
      setLoadingMoreHistory(false);
      return;
    }

    setHasMoreHistory(false);
    if (older.length > 0) {
      patchMessages((prev) => [...older, ...prev]);
    }
    loadingMoreHistoryRef.current = false;
    setLoadingMoreHistory(false);
  }, [hasMoreHistory, patchMessages,lease]);

  // ── Effects ───────────────────────────────────────────────────────────────────

  // Instant restore when returning from notes/memory (before DB fetch completes).
  useEffect(() => {
    if (currentScreen !== 'chat' || !currentConversation?.id) return;
    const cached = messagesForConversation(appMessages, currentConversation.id);
    if (cached.length > 0 && roomMessagesRef.current.length === 0) {
      applyMessages(cached);
      setLoading(false);
    }
  }, [currentScreen, currentConversation?.id, appMessages, applyMessages]);

  useEffect(() => {
    const el = messagesScrollRef.current;
    if (!el) return;
    const onScroll = () => {
      if (programmaticScrollRef.current) return;
      scrollFollowRef.current = isNearBottom();
      if (el.scrollTop <= SCROLL_TOP_THRESHOLD) {
        void loadOlderMessages();
      }
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => el.removeEventListener('scroll', onScroll);
  }, [isNearBottom, loading, roomMessages.length, loadOlderMessages]);

  /** Keeps the visible reading position stable when loadOlderMessages
   * prepends older messages -- without this the browser keeps scrollTop
   * fixed, which visually yanks the user down past what they were reading
   * by however tall the newly-inserted messages are. No-op whenever no
   * prepend is pending (every other roomMessages change). */
  useLayoutEffect(() => {
    const pending = pendingScrollAdjustRef.current;
    if (!pending) return;
    pendingScrollAdjustRef.current = null;
    const el = messagesScrollRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight - pending.scrollHeight + pending.scrollTop;
  }, [roomMessages]);

  useEffect(() => {
    const bar = inputBarRef.current;
    if (!bar) return;
    const measure = () => setComposerPadPx(bar.offsetHeight + 20);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(bar);
    return () => ro.disconnect();
  }, [guidedOpen, captureNudge, inputValue, sending]);

  useEffect(() => {
    if (!user) { setCurrentScreen('welcome'); return; }
    if (currentScreen !== 'chat') return;

    // Never create or auto-select a conversation inside ChatScreen.
    const convId = currentConversation?.id;
    if (!convId) {
      setLoading(false);
      setCurrentScreen('main');
      return;
    }

    activeConvIdRef.current = convId;
    setLoading(true);
    setHasMoreHistory(false);

    let active = true;

    (async () => {
      const { messages: rows, reachedLimit, error } = await fetchRecentMessages(convId, MESSAGE_PAGE_SIZE);

      if (!active || activeConvIdRef.current !== convId) return;

      if (error) {
        setLoading(false);
        return;
      }

      setHasMoreHistory(reachedLimit);
      const cached = messagesForConversation(appMessagesRef.current, convId);
      const prev =
        roomMessagesRef.current.length > 0
          ? roomMessagesRef.current
          : cached;

      let next: Message[];
      if (rows.length === 0) {
        setIsNewRoom(true);
        const pending = prev.filter(
          (m) => m.id.startsWith('temp-') || m.id.startsWith('stream-'),
        );
        if (pending.length) {
          next = dedupeMessages(pending);
        } else if (prev.some((m) => m.id !== 'greeting' && m.content.trim())) {
          next = dedupeMessages(prev);
        } else {
          next = [
            {
              id: 'greeting',
              conversation_id: convId,
              sender: 'ai',
              content: GREETING,
              created_at: new Date().toISOString(),
            },
          ];
        }
      } else {
        // The saved introduction of the first conversation is not the person's words: until she writes, the conversation still waits for its name.
        setIsNewRoom(conversationAwaitsFirstWords(rows));
        const suppressAiId = streamActiveRef.current
          ? persistedTurnRef.current?.aiId ?? null
          : null;
        next = mergeFetchedWithPending(prev, rows, {
          suppressAiMessageId: suppressAiId,
        });
      }

      applyMessages(next);
      setLoading(false);

      // A conversation that already holds the person's words but never got a name (a first message that was only a picture,
      // a reply that was cut off, an older version) is named now, once per visit. Only when the whole conversation is loaded,
      // because the name comes from its first words; the name is read again first, so a name given elsewhere is never replaced.
      const opened = currentConversationRef.current;
      if (!reachedLimit && opened?.id === convId && !namedOnOpenRef.current.has(convId) && titleToGiveOnOpen(opened.title, rows)) {
        namedOnOpenRef.current.add(convId);
        const fresh = (await conversationClient.list(user.id).catch(() => null))?.find((item) => item.id === convId);
        const owed = fresh ? titleToGiveOnOpen(fresh.title, rows) : null;
        if (!owed) return;
        const renamed = await conversationClient.rename(convId, owed).then(() => true, () => false);
        const latest = currentConversationRef.current;
        if (renamed && active && activeConvIdRef.current === convId && latest?.id === convId) {
          setCurrentConversation({ ...latest, title: owed });
        }
      }
    })();

    return () => { active = false;activeConvIdRef.current=null; };
  }, [user, currentConversation?.id, currentScreen, applyMessages, setCurrentScreen, setCurrentConversation]);

  useEffect(() => {
    chatScrollInitRef.current = null;
  }, [currentConversation?.id]);

  // A message sent before the screen or the app was closed may still be waiting: the server goes on by itself.
  useEffect(() => {
    const convId = currentConversation?.id;
    if (currentScreen !== 'chat' || !convId || !user) return;
    let live = true;
    let holding = false;
    const release = () => {
      if (!holding) return;
      holding = false;
      pendingTurnRef.current = null;
      sendLockRef.current = false;
      setQueued(false);
      setSending(false);
    };
    void (async () => {
      const waiting = await fetchWaitingTurn(convId);
      if (!live || !waiting || sendLockRef.current) return;
      const epoch = ++generationEpochRef.current;
      const stillWanted = () => live && epoch === generationEpochRef.current;
      holding = true;
      sendLockRef.current = true;
      pendingTurnRef.current = { turnId: waiting.requestId, content: '' };
      setQueued(waiting.queued);
      setSending(true);
      const saved = await waitForSavedTurn(() => fetchTurnMessages(convId, waiting.requestId), {
        stillWanted,
        pending: standingOfTurn(() => fetchWaitingTurn(convId), waiting.requestId),
        onQueued: (value) => { if (stillWanted()) setQueued(value); },
      });
      if (!stillWanted()) {
        // «стоп» has released the screen itself.
        holding = false;
        return;
      }
      if (saved) {
        const rows = saved.user ? [saved.user, saved.ai] : [saved.ai];
        patchMessages((prev) => dedupeMessages([...prev.filter((m) => m.id !== 'greeting'), ...rows]));
        scrollFollowRef.current = true;
        void refreshPlan();
      }
      release();
    })();
    return () => {
      live = false;
      release();
    };
    // Looked at once for each conversation that is opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentScreen, currentConversation?.id, user?.id]);

  // Snap to bottom before paint when opening a conversation (no animated jump).
  useLayoutEffect(() => {
    const convId = currentConversation?.id;
    if (loading || !convId || roomMessages.length === 0) return;
    if (chatScrollInitRef.current === convId) return;
    chatScrollInitRef.current = convId;
    snapScrollToBottom();
  }, [loading, currentConversation?.id, roomMessages.length, snapScrollToBottom]);

  useEffect(() => {
    if (inputValue.trim() && guidedOpen) setGuidedOpen(false);
  }, [inputValue, guidedOpen]);

  useEffect(() => {
    const convId = currentConversation?.id;
    if (!convId) {
      setPrivacyNoticeAccepted(false);
      return;
    }
    setPrivacyNoticeAccepted(isPrivacyNoticeAccepted(convId));
  }, [currentConversation?.id]);

  useEffect(() => {
    return () => {
      if (streamTimerRef.current) clearTimeout(streamTimerRef.current);
      if (captureNudgeTimerRef.current) clearTimeout(captureNudgeTimerRef.current);
      if(lease?.isCurrent()!==false)syncMessagesToApp();
      // Do not abort in-flight AI — user may open notes/memory mid-reply; send finishes in background.
    };
  }, [syncMessagesToApp,lease]);

  useEffect(() => {
    if (captureNudgeTimerRef.current) clearTimeout(captureNudgeTimerRef.current);
    if (!captureNudge) return;
    const ms = captureNudge.kind === 'memory_saved' ? 3500 : 8000;
    captureNudgeTimerRef.current = setTimeout(() => setCaptureNudge(null), ms);
    return () => {
      if (captureNudgeTimerRef.current) clearTimeout(captureNudgeTimerRef.current);
    };
  }, [captureNudge]);

  /** New message or typing — user stays in dialogue, hide nudge. */
  useEffect(() => {
    if (!captureNudge || !inputValue.trim()) return;
    setCaptureNudge(null);
  }, [inputValue, captureNudge]);

  const dismissCaptureNudge = useCallback(() => {
    setCaptureNudge(null);
  }, []);

  const openNotesFromNudge = useCallback(
    (snippet: string, kind: SelfNoteKind = 'insight') => {
      setNotesCaptureLaunch({ draft: snippet, kind });
      setCaptureNudge(null);
      leaveChatFor('conversation-notes');
    },
    [setNotesCaptureLaunch, leaveChatFor],
  );

  const isPendingTurnMessage = useCallback((id: string) => {
    return id.startsWith('temp-') || id.startsWith('stream-');
  }, []);

  const cancelActiveGeneration = useCallback(() => {
    sendUsageRef.current?.('cancelled');
    generationEpochRef.current += 1;
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    if (streamTimerRef.current) {
      clearTimeout(streamTimerRef.current);
      streamTimerRef.current = null;
    }
    setStream(EMPTY_STREAM);
  }, []);

  const restoreDraftToInput = useCallback((draft: string) => {
    setInputValue(draft);
    requestAnimationFrame(() => {
      const el = inputRef.current;
      if (!el) return;
      el.focus();
      resizeChatComposer(el);
      const len = draft.length;
      el.setSelectionRange(len, len);
    });
  }, []);

  const rollbackPersistedTurn = useCallback(async () => {
    const ids = persistedTurnRef.current;
    persistedTurnRef.current = null;
    if (!ids) return;
    const toDelete = [ids.userId, ids.aiId].filter(Boolean) as string[];
    await Promise.all(toDelete.map((id) => deleteChatMessage(id)));
  }, []);

  /** «стоп» on the server: the message is the person's again; a reply saved before the press arrived is shown. */
  async function takeBack(turnId: string, conversationId: string, draft: string) {
    if (!user) return;
    const state = await cancelAiTurn(turnId, user.id, conversationId);
    if (state === 'too_late') {
      const saved = await fetchTurnMessages(conversationId, turnId);
      if (saved.user && saved.ai && openConversationRef.current === conversationId) {
        const pair = [saved.user, saved.ai];
        patchMessages((prev) => dedupeMessages([...prev, ...pair]));
        setInputValue((current) => (current === draft ? '' : current));
      }
    }
    void refreshPlan();
  }

  const handleStop = useCallback(() => {
    const draft = pendingDraftRef.current;
    const persisted = persistedTurnRef.current;
    const turn = pendingTurnRef.current;
    const stoppedIn = currentConversation?.id;
    cancelActiveGeneration();
    void rollbackPersistedTurn();
    patchMessages((prev) => {
      const drop = new Set<string>();
      if (persisted?.userId) drop.add(persisted.userId);
      if (persisted?.aiId) drop.add(persisted.aiId);
      return prev.filter(
        (m) => !isPendingTurnMessage(m.id) && !drop.has(m.id),
      );
    });
    if (draft) {
      restoreDraftToInput(draft);
      markInputKind(pendingKindRef.current);
    }
    if (pendingImagesRef.current.length > 0) setAttachedImages(pendingImagesRef.current);
    pendingImagesRef.current = [];
    pendingDraftRef.current = '';
    pendingTurnRef.current = null;
    setSendError(null);
    setLastFreeSent(null);
    setSending(false);
    sendLockRef.current = false;
    if (turn && stoppedIn) void takeBack(turn.turnId, stoppedIn, draft);
    // takeBack is made anew on every render; this callback with it when the conversation or the person changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    cancelActiveGeneration,
    patchMessages,
    isPendingTurnMessage,
    restoreDraftToInput,
    markInputKind,
    rollbackPersistedTurn,
    currentConversation?.id,
    user?.id,
  ]);

  // ── Data fetchers ──────────────────────────────────────────────────────────────

  function commitAssistantReply(finalMsg: Message, epoch: number) {
    if (epoch !== generationEpochRef.current) return;
    setStream(EMPTY_STREAM);
    streamActiveRef.current = false;
    patchMessages((prev) =>
      dedupeMessages([...prev.filter((m) => m.id !== finalMsg.id), finalMsg]),
    );
    persistedTurnRef.current = null;
    followTailAfterPaint();
  }

  function revealAssistantReply(displayText: string, finalMsg: Message, epoch: number) {
    const steps = buildRevealSteps(displayText);
    const streamId = `stream-${Date.now()}`;

    streamActiveRef.current = true;
    setStream({ isStreaming: true, streamingId: streamId, revealedText: '' });

    const runStep = (index: number) => {
      if (epoch !== generationEpochRef.current) return;

      const isLast = index >= steps.length - 1;
      const revealedText = steps[index] ?? displayText;

      setStream((prev) =>
        prev.streamingId === streamId ? { ...prev, revealedText } : prev,
      );

      if (isLast) {
        followTailAfterPaint();
        streamTimerRef.current = setTimeout(() => {
          commitAssistantReply(finalMsg, epoch);
        }, 100);
        return;
      }

      streamTimerRef.current = setTimeout(
        () => runStep(index + 1),
        computeChunkPause(revealedText),
      );
    };

    const waitMs = steps.length <= 1 ? 400 : computeInitialDelay(displayText);
    streamTimerRef.current = setTimeout(() => runStep(0), waitMs);
  }

  // A message on its way or a voice being recorded must not be cut off by an automatic update of the page.
  useEffect(() => {
    setAppBusy('chat', sending || shouldStopVoiceDictation(voice.snapshot.phase));
    return () => setAppBusy('chat', false);
  }, [sending, voice.snapshot.phase]);

  // ── Send handler ───────────────────────────────────────────────────────────────

  const shortGate = useShortMessageGate({
    userId: user?.id ?? '',
    conversationId: currentConversation?.id ?? '',
    text: inputValue,
    pictures: attachedImages.length,
    counter,
  });

  // The conversation whose last free message has just been sent: from that moment nothing more goes.
  const [lastFreeSent, setLastFreeSent] = useState<string | null>(null);
  const freeOver = freeIsOver(tier, counter, lastFreeSent === currentConversation?.id);
  // «стоп» is the premium plan's (and an account without limits); the others wait for the reply (29.11.2026).
  const canStop = tier === 'premium' || !!counter?.unlimited;

  async function handleSend(confirmedShort = false) {
    if (shouldStopVoiceDictation(voice.snapshot.phase)) {
      voice.stop();
      return;
    }
    if ((!inputValue.trim() && attachedImages.length === 0) || lengthState.tooLong || fileReading || imagePreparing || sending || sendLockRef.current || !user || !currentConversation) {
      return;
    }
    if (freeOver) return;
    if (shortGate.holds(confirmedShort)) return;
    const convId = currentConversation.id;
    if (isLastFreeMessage(tier, counter)) setLastFreeSent(convId);
    const content = inputValue.trim();
    const sentImages = attachedImages;
    // A retry reuses the turn id only for the same text with the same pictures.
    const turnKey = `${content}|img:${sentImages.map((image) => image.data.length).join(',')}`;
    const turnId = resolveTurnId(pendingTurnRef.current, turnKey);
    pendingTurnRef.current = { turnId, content: turnKey };
    const epoch = ++generationEpochRef.current;
    const abortController = new AbortController();
    abortControllerRef.current = abortController;
    const revoke=()=>{lease?.setDraft(convId,pendingDraftRef.current||content);generationEpochRef.current+=1;abortController.abort();if(streamTimerRef.current)clearTimeout(streamTimerRef.current);};
    if(lease?.signal.aborted||lease?.isCurrent()===false)return;
    const finishUsage=startUsageOperation('chat.send.attempt');
    sendUsageRef.current=finishUsage;
    lease?.signal.addEventListener('abort',revoke,{once:true});

    pendingDraftRef.current = content;
    const sentKind = inputKind;
    pendingKindRef.current = sentKind;
    setSupportReport('none');
    setFileNote(null);
    setSendError(null);
    setCaptureNudge(null);
    setInputValue('');
    pendingImagesRef.current = sentImages;
    setAttachedImages([]);
    setSending(true);
    sendLockRef.current = true;
    setGuidedOpen(false);
    if (inputRef.current) inputRef.current.style.height = 'auto';

    const tempId = `temp-${turnId}`;
    const tempMsg: Message = {
      id: tempId,
      conversation_id: convId,
      sender: 'user',
      content,
      created_at: new Date().toISOString(),
      client_message_id: turnId,
    };
    if (sentImages.length > 0) photoPreviewsRef.current.set(tempId, sentImages.map((image) => image.previewUrl));
    scrollFollowRef.current = true;
    patchMessages((prev) => [...prev.filter((m) => m.id !== 'greeting'), tempMsg]);
    followTailAfterPaint();

    const failSend = (userMessage: string, outcome:'error'|'blocked'='error') => {
      if (epoch !== generationEpochRef.current) return;
      finishUsage(outcome);
      // The message did not go: whether it was counted, the counter says.
      setLastFreeSent(null);
      setSendError(userMessage);
      patchMessages((prev) => prev.filter((m) => m.id !== tempId));
      restoreDraftToInput(content);
      markInputKind(sentKind);
      setAttachedImages(sentImages);
    };

    const userCapture = detectUserCaptureIntent(content);
    let notesNudgeFromUser = false;
    let rememberSnippet = '';
    let rememberBefore: ReturnType<typeof takeMemorySnapshot> | null = null;

    if (userCapture?.action === 'dialog_memory') {
      const memoryContext = roomMessagesRef.current
        .filter(
          (m) =>
            m.id !== 'greeting' &&
            !m.id.startsWith('stream-') &&
            m.content.trim(),
        )
        .map((m) => ({ sender: m.sender, content: m.content }));
      rememberSnippet = resolveMemoryPayloadFromChat(content, memoryContext);
      // What the new memory holds before the request. "Запомнила" is shown only if it really holds something new
      // after the reply (see rememberConfirmation.ts); the old summary is switched off and is not written to.
      rememberBefore = takeMemorySnapshot(convId);
    } else if (userCapture?.action === 'notes') {
      const key = nudgeDedupeKey('notes', userCapture.payload);
      if (lastCaptureNudgeKeyRef.current !== key) {
        lastCaptureNudgeKeyRef.current = key;
        notesNudgeFromUser = true;
        setCaptureNudge({
          kind: 'notes',
          snippet: userCapture.payload,
          source: 'user',
        });
      }
    }

    try {
      const persistedTurn = await fetchTurnMessages(convId, turnId);
      if (epoch !== generationEpochRef.current) return;

      let aiText: string;
      // What is saved as the person's message: the typed text, plus the picture description lines the server used.
      let userContent = content;

      if (persistedTurn.ai?.content?.trim()) {
        aiText = prepareAiDisplayText(persistedTurn.ai.content);
      } else {
        const timeGap = buildClientTimeGap(roomMessages);
        const showQueued = (value: boolean) => { if (epoch === generationEpochRef.current) setQueued(value); };

        const stopWatching = watchQueue({ pending: standingOfTurn(() => fetchWaitingTurn(convId), turnId), onQueued: showQueued });
        const aiResult = await sendAiMessage({
          message: content,
          conversationId: convId,
          userId: user.id,
          requestId: turnId,
          timeGap,
          images: sentImages.map((image) => ({ mime: image.mime, data: image.data })),
          inputKind: sentKind,
          signal: abortController.signal,
        }).finally(stopWatching);

        // Whatever the result (an answer, "the messages are used up", a failure), the counter is read again.
        void refreshPlan();

        if (epoch !== generationEpochRef.current) return;

        if (!isAiSendSuccess(aiResult)) {
          // The server keeps the reply even when it did not reach the app (migration 127): it is looked for first,
          // for longer when the connection is what failed, and for as long as the server still works on the message.
          const lost = aiResult.status === 'network_error' || aiResult.status === 'http_error' || aiResult.status === 'empty_response';
          const saved = aiResult.status === 'limit_error' || aiResult.status === 'images_error' ? null
            : await waitForSavedTurn(() => fetchTurnMessages(convId, turnId), {
              attempts: lost ? 5 : 1, stillWanted: () => epoch === generationEpochRef.current,
              pending: standingOfTurn(() => fetchWaitingTurn(convId), turnId), onQueued: showQueued,
            });
          if (epoch !== generationEpochRef.current) return;
          if (!saved) {
            // A refusal because the messages are spent says the day they come back (the server's own text is the fallback).
            const dated = aiResult.status === 'rate_limit' && counter ? exhaustedReply(counter, tier, undefined, aiResult.userMessage) : null;
            failSend(
              dated ??
                aiResult.userMessage ??
                'Сейчас не могу ответить. Попробуй ещё раз.',
              aiResult.status==='rate_limit'||aiResult.status==='limit_error'?'blocked':'error',
            );
            if (aiResult.supportReport) setSupportReport('offer');
            return;
          }
          aiText = prepareAiDisplayText(saved.ai.content);
          userContent = saved.user?.content ?? content;
        } else {
          aiText = prepareAiDisplayText(aiResult.content);
          userContent = aiResult.userText ?? content;
        }
      }

      if (!notesNudgeFromUser && detectAiNotesNudge(aiText)) {
        const draft = notesDraftFromContext(content, aiText);
        const key = nudgeDedupeKey('notes-ai', draft);
        if (lastCaptureNudgeKeyRef.current !== key) {
          lastCaptureNudgeKeyRef.current = key;
          setCaptureNudge({ kind: 'notes', snippet: draft, source: 'ai' });
        }
      }

      // A picture without words gives no name: the conversation stays «new» and is named from the first words that come.
      const newTitle = isNewRoom ? titleFromWords(content) : null;
      if (newTitle) {
        const renamed=await conversationClient.rename(convId,newTitle).then(()=>true,()=>false);
        if(epoch!==generationEpochRef.current)return;
        if(renamed){setCurrentConversation({ ...currentConversation, title: newTitle });setIsNewRoom(false);}
      }

      const turnOpts = { userId: user.id, clientMessageId: turnId };

      const { message: savedUserRow, error: userSaveErr } = await insertChatMessage(
        convId,
        'user',
        userContent,
        turnOpts,
      );
      if (userSaveErr) {
        console.error('[chat] user message not saved:', userSaveErr);
      }
      if(userSaveErr||!savedUserRow)throw Error('turn_not_saved');
      if(epoch!==generationEpochRef.current||lease?.isCurrent()===false)return;

      const { message: aiSavedRow, error: aiSaveErr } = await insertChatMessage(
        convId,
        'ai',
        aiText,
        turnOpts,
      );
      if (aiSaveErr) {
        console.error('[chat] ai message not saved:', aiSaveErr);
      }
      const savedTurn=requirePersistedTurn({message:savedUserRow,error:userSaveErr},{message:aiSavedRow,error:aiSaveErr});

      persistedTurnRef.current = {
        userId: savedUserRow?.id,
        aiId: aiSavedRow?.id,
      };
      if (savedUserRow && sentImages.length > 0) {
        photoPreviewsRef.current.set(savedUserRow.id, sentImages.map((image) => image.previewUrl));
      }

      if (rememberBefore !== null) {
        const snippet = rememberSnippet;
        void rememberBefore
          .then((before) =>
            waitForRememberedItem({ before, takeSnapshot: () => takeMemorySnapshot(convId) }),
          )
          .then((stored) => {
            if (!stored || openConversationRef.current !== convId) return;
            const key = nudgeDedupeKey('memory', snippet);
            if (lastCaptureNudgeKeyRef.current === key) return;
            lastCaptureNudgeKeyRef.current = key;
            setCaptureNudge({ kind: 'memory_saved', snippet });
          });
      }

      if (epoch !== generationEpochRef.current) {
        await rollbackPersistedTurn();
        return;
      }

      await conversationClient.touch(convId).catch(()=>{});
      if(epoch!==generationEpochRef.current||lease?.isCurrent()===false)return;

      // The counter and the warning follow every answered message.
      void refreshPlan();

      pendingDraftRef.current = '';
      pendingImagesRef.current = [];
      pendingTurnRef.current = null;
      setSendError(null);
      abortControllerRef.current = null;

      const savedUser: Message = savedTurn.user;
      const finalAiMsg: Message = savedTurn.ai;

      scrollFollowRef.current = true;

      commitIfCurrent(null,()=>epoch===generationEpochRef.current&&lease?.isCurrent()!==false,()=>patchMessages((prev) => [
        ...prev.filter((m) => m.id !== tempId && m.id !== 'greeting'),
        savedUser,
      ]));
      followTailAfterPaint();

      if (shouldAnimateReveal(aiText)) {
        revealAssistantReply(aiText, finalAiMsg, epoch);
      } else {
        setStream({
          isStreaming: true,
          streamingId: `stream-${Date.now()}`,
          revealedText: '',
        });
        streamTimerRef.current = setTimeout(() => {
          if (epoch !== generationEpochRef.current) return;
          commitAssistantReply(finalAiMsg, epoch);
        }, 420);
      }
      finishUsage('success');
    } catch (err) {
      if (isAiRequestAborted(err) || epoch !== generationEpochRef.current) {
        return;
      }
      console.error('[chat] send failed:', err);
      failSend(err instanceof Error&&err.message==='turn_not_saved'?'Ответ не удалось сохранить. Текст сообщения возвращён в поле ввода. Попробуй ещё раз.':'Сейчас не могу ответить. Попробуй ещё раз.');
    } finally {
      finishUsage('cancelled'); // Only unfinished/aborted attempts; the first terminal outcome wins.
      if(sendUsageRef.current===finishUsage)sendUsageRef.current=null;
      lease?.signal.removeEventListener('abort',revoke);
      if (epoch === generationEpochRef.current) {
        setQueued(false);
        setSending(false);
        sendLockRef.current = false;
        abortControllerRef.current = null;
      }
    }
  }

  function handleInputChange(e: ChangeEvent<HTMLTextAreaElement>) {
    voice.clearError();
    setInputValue(e.target.value);
    resizeChatComposer(inputRef.current);
  }

  // Attaching a file = turning it into text in the browser and putting that text into the box, as if it had been
  // pasted. Nothing is sent until the person presses Send, and the usual 10,000-character limit applies.
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [fileReading, setFileReading] = useState(false);
  // Which pick is the current one. A result is used only if no newer pick started and the conversation did not
  // change while the file was being read; otherwise it would land in the wrong draft.
  const fileOperationRef = useRef(0);
  const openConversationId = currentConversation?.id ?? null;
  // The conversation open right now, for callbacks that finish later (the "Запомнила" line, a picked file).
  const openConversationRef = useRef<string | null>(openConversationId);
  useEffect(() => {
    openConversationRef.current = openConversationId;
    fileOperationRef.current += 1;
    setFileReading(false);
    setImagePreparing(false);
    setAttachedImages([]);
    setImagesConsentOpen(false);
    pendingImageFilesRef.current = null;
  }, [openConversationId]);

  // Opens the chosen pictures, shrinks them and puts the previews under the box. A result is used only if no newer pick
  // started and the conversation did not change meanwhile.
  async function attachImageFiles(pictures: File[]) {
    const operation = ++fileOperationRef.current;
    setImagePreparing(true);
    try {
      let attached = attachedImages.length;
      const prepared: PreparedImage[] = [];
      for (const file of pictures) {
        const problem = checkImageBeforeReading(file, attached);
        if (problem) {
          setSendError(imageProblemMessage(problem));
          break;
        }
        const image = await prepareImageFile(file);
        if (operation !== fileOperationRef.current) return;
        prepared.push(image);
        attached += 1;
      }
      if (prepared.length > 0) setAttachedImages((current) => [...current, ...prepared].slice(0, IMAGE_MAX_COUNT));
    } catch (error) {
      if (operation !== fileOperationRef.current) return;
      setSendError(imageProblemMessage(error instanceof ImageAttachmentError ? error.problem : 'unreadable'));
    } finally {
      if (operation === fileOperationRef.current) setImagePreparing(false);
    }
  }

  async function acceptImagesConsent() {
    if (!user) return;
    const saved = await recordImagesConsent((fn, args) => Promise.resolve(supabase.rpc(fn, args)), navigator.userAgent);
    setImagesConsentOpen(false);
    const files = pendingImageFilesRef.current;
    pendingImageFilesRef.current = null;
    if (!saved) {
      setSendError('Не получилось сохранить согласие. Попробуйте ещё раз.');
      return;
    }
    markImagesConsentGiven(user.id);
    setImagesConsent(true);
    if (files && files.length > 0) await attachImageFiles(files);
  }

  function declineImagesConsent() {
    setImagesConsentOpen(false);
    pendingImageFilesRef.current = null;
  }

  async function handleFilePicked(e: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    e.target.value = ''; // so the same file can be picked again
    if (files.length === 0) return;
    setSendError(null);

    if (imagesEnabled && isImageFile(files[0])) {
      const pictures = files.filter((candidate) => isImageFile(candidate));
      if (!imagesConsent) {
        // The picture consent is asked once, before the first picture; the chosen files wait for the answer.
        pendingImageFilesRef.current = pictures;
        setImagesConsentOpen(true);
        return;
      }
      await attachImageFiles(pictures);
      return;
    }

    const file = files[0];
    setFileReading(true);
    const operation = ++fileOperationRef.current;
    try {
      const text = await readFileAsText(file);
      if (operation !== fileOperationRef.current) return;
      const built = messageFromFileText(file.name, text);
      if (!built.ok) {
        setSendError(fileProblemMessage(built.problem, built.length));
        return;
      }
      // The files of the month are counted by messages; the server is the guard, this says it before the sending.
      if (counter && !counter.unlimited) {
        const usage = await fetchAttachmentUsage();
        if (operation !== fileOperationRef.current) return;
        if (usage && usage.filesUsed >= usage.filesLimit) {
          setSendError(`Файлы на этот месяц закончились: ${usage.filesLimit} из ${usage.filesLimit}.`);
          return;
        }
        setFileNote(usage ? `Это ${usage.filesUsed + 1}-й файл из ${usage.filesLimit} в этом месяце.` : null);
      }
      markInputKind('file');
      setInputValue((current) => (current.trim() ? `${current.trim()}

${built.message}` : built.message));
      requestAnimationFrame(() => {
        resizeChatComposer(inputRef.current);
        inputRef.current?.focus();
      });
    } catch (error) {
      if (operation !== fileOperationRef.current) return;
      const problem = error instanceof FileTextError ? error.problem : 'unreadable';
      setSendError(fileProblemMessage(problem, error instanceof FileTextError ? error.length : undefined));
    } finally {
      if (operation === fileOperationRef.current) setFileReading(false);
    }
  }

  function insertGuidedPhrase(phrase: string) {
    voice.clearError();
    setInputValue(phrase);
    setGuidedOpen(false);
    requestAnimationFrame(() => {
      if (inputRef.current) {
        inputRef.current.focus();
        resizeChatComposer(inputRef.current);
      }
    });
  }

  const roomTitle = currentConversation?.title || 'Новая беседа';
  const isWaiting = sending && !stream.isStreaming;
  const voiceActive = shouldStopVoiceDictation(voice.snapshot.phase);
  const voiceComposer = voiceComposerMode(voice.snapshot.phase);
  useLayoutEffect(() => {
    resizeChatComposer(inputRef.current, undefined, voiceComposer === 'recording');
    // ThemeProvider updates the root font size in its layout effect after this child.
    const frame = requestAnimationFrame(() => resizeChatComposer(inputRef.current, undefined, voiceComposer === 'recording'));
    return () => cancelAnimationFrame(frame);
  }, [inputValue, voiceActive, voiceComposer, loading, interfaceSize]);
  // The cap follows what is visible: the keyboard opening or closing, a turned phone.
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const fit = () => resizeChatComposer(inputRef.current);
    viewport.addEventListener('resize', fit);
    return () => viewport.removeEventListener('resize', fit);
  }, []);

  // The card is a question about what to do next. Once a session is under
  // way, or once the chat is busy sending, there is no "next" left to ask
  // about, so the card closes itself rather than lingering over a composer
  // that has already moved on.
  useEffect(() => {
    if (sending || voiceComposer !== 'compose') setVoiceConsentOpen(false);
  }, [sending, voiceComposer]);

  function handleVoicePress() {
    // Recognised on the server: there is no package to download and nothing to agree to first.
    if (cloudVoice.dictationOnServer) {
      setVoiceConsentOpen(false);
      void voice.start();
      return;
    }
    const decision = voiceDownloadDecision({
      supported: voice.snapshot.supported,
      packageCached: voice.packageCached,
      consentRemembered: voice.consentRemembered,
    });
    if (decision === 'ask') {
      voice.clearError();
      setVoiceConsentOpen(true);
      return;
    }
    setVoiceConsentOpen(false);
    void voice.start();
  }

  function handleVoiceConsentAccept() {
    voice.rememberConsent();
    setVoiceConsentOpen(false);
    void voice.start();
  }

  function handleVoiceConsentCancel() {
    // Deliberately persists nothing. Declining is "not now", not "never":
    // the microphone stays pressable and the next press asks again.
    setVoiceConsentOpen(false);
  }
  const suppressAiMessageId =
    stream.isStreaming ? persistedTurnRef.current?.aiId ?? null : null;
  const visibleMessages = suppressAiMessageId
    ? roomMessages.filter((m) => m.id !== suppressAiMessageId)
    : roomMessages;

  // Thumbs under the answers: the marks already given are read once per answer (a mark made now is kept in the same map).
  const [feedbackMarks, setFeedbackMarks] = useState<Record<string, FeedbackState>>({});
  const askedFeedbackIdsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    const ids = visibleMessages.filter(canMarkMessage).map((m) => m.id).filter((id) => !askedFeedbackIdsRef.current.has(id));
    if (ids.length === 0) return;
    ids.forEach((id) => askedFeedbackIdsRef.current.add(id));
    void loadFeedback(supabaseFeedbackDeps, ids).then((found) => {
      if (Object.keys(found).length > 0) setFeedbackMarks((prev) => ({ ...found, ...prev }));
    });
  }, [visibleMessages]);
  const changeFeedbackMark = (messageId: string, next: FeedbackState | null) =>
    setFeedbackMarks((prev) => {
      const copy = { ...prev };
      if (next) copy[messageId] = next;
      else delete copy[messageId];
      return copy;
    });

  const trimmedSearch = searchQuery.trim();
  const matchingMessageIds = useMemo(
    () => findMatchingMessageIds(visibleMessages, trimmedSearch),
    [visibleMessages, trimmedSearch],
  );
  const matchCount = matchingMessageIds.length;
  const activeMatchId =
    matchCount > 0 ? matchingMessageIds[activeMatchIndex] ?? null : null;

  const closeSearch = useCallback(() => {
    setSearchOpen(false);
    setSearchQuery('');
    setActiveMatchIndex(0);
  }, []);

  const openSearch = useCallback(() => {
    setSearchOpen(true);
    requestAnimationFrame(() => searchInputRef.current?.focus());
  }, []);

  useEffect(() => {
    if (!shouldLoadFullHistoryForSearch({ searchOpen, hasMoreHistory, loadingMoreHistory })) return;
    void loadAllHistoryForSearch();
  }, [searchOpen, hasMoreHistory, loadingMoreHistory, loadAllHistoryForSearch]);

  useEffect(() => {
    setActiveMatchIndex(0);
  }, [trimmedSearch]);

  useEffect(() => {
    if (!trimmedSearch || !activeMatchId) return;
    const el = messagesScrollRef.current?.querySelector(
      `[data-message-id="${activeMatchId}"]`,
    );
    el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [trimmedSearch, activeMatchId, activeMatchIndex]);

  const goToPrevMatch = useCallback(() => {
    if (matchCount === 0) return;
    setActiveMatchIndex((i) => (i - 1 + matchCount) % matchCount);
  }, [matchCount]);

  const goToNextMatch = useCallback(() => {
    if (matchCount === 0) return;
    setActiveMatchIndex((i) => (i + 1) % matchCount);
  }, [matchCount]);

  const dynamicsReady = useDynamicsReady(currentConversation?.id);

  useLayoutEffect(() => {
    // The conversation owns scrolling; the page behind its composer must not.
    const root = document.documentElement;
    const viewport = window.visualViewport;
    const fit = () => {
      root.style.setProperty('--chat-viewport-height', `${viewport?.height ?? window.innerHeight}px`);
      root.style.setProperty('--chat-viewport-top', `${viewport?.offsetTop ?? 0}px`);
    };
    root.classList.add('chat-viewport');
    window.scrollTo(0, 0);
    fit();
    viewport?.addEventListener('resize', fit);
    viewport?.addEventListener('scroll', fit);
    window.addEventListener('resize', fit);
    return () => {
      viewport?.removeEventListener('resize', fit);
      viewport?.removeEventListener('scroll', fit);
      window.removeEventListener('resize', fit);
      root.classList.remove('chat-viewport');
      root.style.removeProperty('--chat-viewport-height');
      root.style.removeProperty('--chat-viewport-top');
    };
  }, []);

  if (loading && roomMessages.length === 0) {
    return (
      <div className={`chat-screen h-[100dvh] ${theme.bg} flex items-center justify-center`}>
        <div className={`w-5 h-5 border-2 ${theme.spinnerBorder} ${theme.spinnerTop} rounded-full animate-spin`} />
      </div>
    );
  }

  return (
    <div className={`chat-screen h-[100dvh] flex flex-col overflow-hidden ${theme.bg}`}>

      {/* ── Top nav ───────────────────────────────────────────────────────────── */}
      <div
        className="shrink-0 z-20"
        style={{ backdropFilter: 'blur(12px)', WebkitBackdropFilter: 'blur(12px)' }}
      >
        <div
          className="absolute inset-0 pointer-events-none"
          style={{ background: `linear-gradient(to bottom, ${theme.bgHex}fa, ${theme.bgHex}b8)` }}
        />
        <div className={`relative pt-6 pb-3 flex flex-nowrap sm:flex-wrap items-center gap-1 sm:gap-3 ${LAYOUT_CONTAINER_CLASS}`}>
          <button data-usage-id="ChatScreen.button.1"
            onClick={() => navigateBack()}
            aria-label="Назад"
            className={`${theme.textSecondary} transition-opacity duration-200 opacity-80 hover:opacity-100 text-xl leading-none w-[32px] h-[32px] sm:w-8 sm:h-8 flex items-center justify-center shrink-0`}
          >
            ←
          </button>
          <span title={roomTitle} className={`${theme.textSecondary} text-xs font-light tracking-[0.12em] truncate opacity-85 flex-1 min-w-0 sm:min-w-[6rem]`}>
            {roomTitle}
          </span>
          <MobileChatActions conversationId={currentConversation?.id} ready={dynamicsReady} searchOpen={searchOpen}
            onSearch={() => (searchOpen ? closeSearch() : openSearch())}
            onMemory={() => leaveChatFor('memory')}
            onCabinet={() => leaveChatFor('profile')}
            onDynamics={() => leaveChatFor('conversation-dynamics')}
            onNotes={() => {
              if (captureNudge?.kind === 'notes') { openNotesFromNudge(captureNudge.snippet); return; }
              leaveChatFor('conversation-notes');
            }}
            memorySaved={captureNudge?.kind === 'memory_saved'} notesNudge={captureNudge?.kind === 'notes'} voice={voiceMenu} />
          <div className="ml-auto hidden sm:flex shrink-0 items-center gap-1 sm:gap-3">
          <InterfaceSizePicker compact />
          <button data-usage-id="ChatScreen.button.2"
            type="button"
            onClick={() => (searchOpen ? closeSearch() : openSearch())}
            className={`shrink-0 p-2 rounded-lg transition-opacity duration-300 ${
              searchOpen ? 'opacity-100 ring-1 ring-[#c9a96e]/35' : 'opacity-70 hover:opacity-100'
            } ${theme.surfaceHover}`}
            aria-label={searchOpen ? 'Закрыть поиск' : 'Поиск в диалоге'}
            title={searchOpen ? 'Закрыть поиск' : 'Поиск в диалоге'}
          >
            <Search className={`w-4 h-4 ${theme.textSecondary}`} strokeWidth={1.5} />
          </button>
          <button data-usage-id="ChatScreen.button.3"
            type="button"
            onClick={() => leaveChatFor('memory')}
            className={`shrink-0 p-2 rounded-lg transition-opacity duration-300 opacity-70 hover:opacity-100 ${theme.surfaceHover}`}
            aria-label="Память беседы"
            title="Память беседы"
          >
            <Brain
              className={`w-4 h-4 transition-colors duration-300 ${
                captureNudge?.kind === 'memory_saved' ? 'text-[#c9a96e]/90' : theme.textSecondary
              }`}
              strokeWidth={1.5}
            />
          </button>
          <button data-usage-id="ChatScreen.button.cabinet"
            type="button"
            onClick={() => leaveChatFor('profile')}
            className={`shrink-0 p-2 rounded-lg transition-opacity duration-300 opacity-70 hover:opacity-100 ${theme.surfaceHover}`}
            aria-label="Личный кабинет"
            title="Личный кабинет"
          >
            <User className={`w-4 h-4 ${theme.textSecondary}`} strokeWidth={1.5} />
          </button>
          <button data-usage-id="ChatScreen.button.4"
            type="button"
            onClick={() => leaveChatFor('conversation-dynamics')}
            disabled={!currentConversation?.id}
            className={`relative shrink-0 p-2 rounded-lg transition-opacity duration-300 opacity-70 hover:opacity-100 disabled:opacity-30 ${theme.surfaceHover}`}
            aria-label={DYNAMICS_COPY.title}
            data-tour="dynamics"
            title={DYNAMICS_COPY.title}
          >
            <Activity className={`w-4 h-4 ${theme.textSecondary}`} strokeWidth={1.5} />
            {currentConversation?.id && dynamicsReady && <DynamicsReadyIndicator quiet
              className={`absolute -right-0.5 -top-0.5 rounded-sm p-0.5 ${theme.bg}`} />}
          </button>
          <button data-usage-id="ChatScreen.button.5"
            type="button"
            onClick={() => {
              if (captureNudge?.kind === 'notes') {
                openNotesFromNudge(captureNudge.snippet);
                return;
              }
              leaveChatFor('conversation-notes');
            }}
            disabled={!currentConversation?.id}
            className={`shrink-0 p-2 rounded-lg transition-all duration-300 disabled:opacity-30 ${
              captureNudge?.kind === 'notes'
                ? 'opacity-100 ring-1 ring-[#c9a96e]/40 bg-[#c9a96e]/10'
                : 'opacity-70 hover:opacity-100'
            } ${theme.surfaceHover}`}
            aria-label={REFLECTION_COPY.openAria}
            data-tour="notes"
            title={
              captureNudge?.kind === 'notes'
                ? CAPTURE_NUDGE_COPY.notesTitle
                : REFLECTION_COPY.title
            }
          >
            <Feather
              className={`w-4 h-4 transition-colors duration-300 ${
                captureNudge?.kind === 'notes' ? 'text-[#c9a96e]' : theme.textSecondary
              }`}
              strokeWidth={1.5}
            />
          </button>
          {voiceMenu && (
            <button data-usage-id="ChatScreen.button.voiceChoice"
              type="button"
              onClick={voiceMenu.onOpen}
              disabled={!currentConversation?.id}
              className={`relative shrink-0 p-2 rounded-lg transition-opacity duration-300 opacity-70 hover:opacity-100 disabled:opacity-30 ${theme.surfaceHover}`}
              aria-label={VOICE_CHOICE_COPY.menuItem}
              data-tour="voice-choice"
              title={VOICE_CHOICE_COPY.menuItem}
            >
              <Volume2 className={`w-4 h-4 ${theme.textSecondary}`} strokeWidth={1.5} />
              {voiceMenu.locked && <Lock className={`absolute -right-0.5 -top-0.5 h-3 w-3 rounded-sm p-px ${theme.bg} ${theme.textSecondary}`} strokeWidth={1.5} aria-hidden />}
            </button>
          )}
          <EmergencyHelpButton />
          </div>
        </div>
        {searchOpen && (
          <div className={`relative pb-3 ${LAYOUT_CONTAINER_CLASS}`}>
            <div className={`flex items-center gap-2 rounded-xl px-3 py-2 border ${theme.inputBg} ${theme.inputBorder}`}>
              <Search className={`w-3.5 h-3.5 shrink-0 ${theme.textMuted}`} strokeWidth={1.5} />
              <input
                ref={searchInputRef}
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Поиск в этом диалоге…"
                className={`flex-1 min-w-0 bg-transparent outline-none font-light text-sm ${theme.inputText} ${theme.inputPlaceholder}`}
                aria-label="Поиск по сообщениям"
              />
              {trimmedSearch && (
                <span className={`shrink-0 text-[11px] font-light tabular-nums ${theme.textMuted}`}>
                  {matchCount > 0
                    ? `${activeMatchIndex + 1}/${matchCount}`
                    : '0'}
                </span>
              )}
              {matchCount > 1 && (
                <>
                  <button data-usage-id="ChatScreen.button.6"
                    type="button"
                    onClick={goToPrevMatch}
                    className={`shrink-0 p-1 rounded ${theme.surfaceHover}`}
                    aria-label="Предыдущее совпадение"
                  >
                    <ChevronUp className={`w-3.5 h-3.5 ${theme.textSecondary}`} strokeWidth={1.5} />
                  </button>
                  <button data-usage-id="ChatScreen.button.7"
                    type="button"
                    onClick={goToNextMatch}
                    className={`shrink-0 p-1 rounded ${theme.surfaceHover}`}
                    aria-label="Следующее совпадение"
                  >
                    <ChevronDown className={`w-3.5 h-3.5 ${theme.textSecondary}`} strokeWidth={1.5} />
                  </button>
                </>
              )}
              <button data-usage-id="ChatScreen.button.8"
                type="button"
                onClick={closeSearch}
                className={`shrink-0 p-1 rounded ${theme.textMuted} opacity-70 hover:opacity-100`}
                aria-label="Очистить поиск"
              >
                <X className="w-3.5 h-3.5" strokeWidth={1.5} />
              </button>
            </div>
            {trimmedSearch && matchCount === 0 && (
              <p className={`mt-2 text-[11px] font-light px-1 ${theme.textMuted}`}>
                Ничего не найдено
              </p>
            )}
          </div>
        )}
        <div className={`relative h-px ${LAYOUT_CONTAINER_CLASS}`}>
          <div className={`h-px ${theme.divider} opacity-25`} />
        </div>
      </div>

      {/* ── Messages ──────────────────────────────────────────────────────────── */}
      <div
        ref={messagesScrollRef}
        data-chat-messages
        className="flex-1 min-h-0 overflow-y-auto overscroll-contain scrollbar-hide"
      >
        <div
          className={`${LAYOUT_CONTAINER_CLASS} py-4 space-y-5`}
          style={{ paddingBottom: composerPadPx }}
        >
          {loadingMoreHistory && (
            <p className={`${theme.textMuted} text-center text-xs font-light`}>
              Загружаю более раннюю историю…
            </p>
          )}
          {visibleMessages.map((msg, index) => (
            <MessageRow
              key={msg.id}
              msg={msg}
              theme={theme}
              index={index}
              animateEnter={index >= visibleMessages.length - 2}
              searchQuery={trimmedSearch || undefined}
              isSearchMatch={trimmedSearch ? matchingMessageIds.includes(msg.id) : false}
              isActiveSearchMatch={msg.id === activeMatchId}
              photoPreviews={photoPreviewsRef.current.get(msg.id)}
              conversationId={currentConversation?.id}
              feedback={feedbackMarks[msg.id] ?? null}
              onFeedbackChange={changeFeedbackMark}
              listen={cloudVoice.canListen && canMarkMessage(msg) ? {
                phase: cloudVoice.speech.messageId === msg.id ? cloudVoice.speech.phase : 'idle',
                failed: cloudVoice.speech.failedMessageId === msg.id,
                notEnoughMinutes: cloudVoice.speech.notEnoughMinutes,
                supportNeeded: cloudVoice.speech.supportNeeded,
                onPress: () => {
                  // The first «Слушать» of a conversation asks which voice to read in; a reading that is going on is only stopped.
                  if (cloudVoice.voiceNeedsChoice && cloudVoice.speech.phase === 'idle') {
                    setFirstListenFor(msg.id);
                    return;
                  }
                  cloudVoice.toggleListen(msg.id);
                },
              } : undefined}
            />
          ))}

          {stream.isStreaming && stream.streamingId && (
            <StreamingMessage
              revealedText={stream.revealedText}
              theme={theme}
              isWaiting={!stream.revealedText}
            />
          )}

          {isWaiting && (
            <div className="pt-1">
              <TypingIndicator />
            </div>
          )}
          {isWaiting && queued && (
            <p className={`text-xs font-light px-1 leading-relaxed ${theme.textSecondary}`} role="status">
              {QUEUE_NOTICE}
            </p>
          )}

          {/* The free messages are out: what Stacy has understood arrives here (migration 125). */}
          {user && currentConversation?.id && !trimmedSearch && freeOver && (
            <TrialReportCard
              key={currentConversation.id}
              replyPending={sending}
              userId={user.id}
              conversationId={currentConversation.id}
              deps={supabaseTrialReportDeps}
              onConnect={() => navigateTo('tariffs')}
            />
          )}

          <div ref={messagesEndRef} className="h-1" aria-hidden />
        </div>
      </div>

      {/* ── Input bar ─────────────────────────────────────────────────────────── */}
      <div
        ref={inputBarRef}
        className="shrink-0 z-20 relative"
      >
        {captureNudge && (
          <div
            className={`absolute left-0 right-0 bottom-full z-30 pb-2 pointer-events-none ${LAYOUT_CONTAINER_CLASS}`}
          >
            <div className="pointer-events-auto">
              <CaptureNudgePanel
                nudge={captureNudge}
                theme={theme}
                onDismiss={dismissCaptureNudge}
                onOpenNotes={(snippet) => openNotesFromNudge(snippet)}
                onOpenMemory={() => {
                  dismissCaptureNudge();
                  leaveChatFor('memory');
                }}
              />
            </div>
          </div>
        )}

        {/* Gradient fade from transparent to bg — masks messages scrolling under */}
        <div
          className={`absolute bottom-full left-0 right-0 pointer-events-none transition-[height] duration-300 ${
            captureNudge ? 'h-16' : 'h-10'
          }`}
          style={{
            background: `linear-gradient(to top, ${theme.bgHex}, transparent)`,
          }}
        />

        <div
          className={`${theme.bg} border-t ${theme.border} border-opacity-30`}
          style={{ backdropFilter: 'blur(8px)', WebkitBackdropFilter: 'blur(8px)' }}
        >
          <div className={`${LAYOUT_CONTAINER_CLASS} py-3 pb-safe`}>

            {/* Privacy notice — new empty chat only, client UI (not in AI history) */}
            {showPrivacyNotice && (
              <div
                className={`mb-3 rounded-xl border ${theme.border} ${theme.surface} px-4 py-3 flex items-start gap-3`}
                role="note"
                aria-live="polite"
              >
                <Shield
                  className={`w-4 h-4 mt-0.5 shrink-0 ${theme.textSecondary} opacity-80`}
                  strokeWidth={1.5}
                />
                <div className="flex-1 min-w-0">
                  <p className={`${theme.textSecondary} text-xs font-light leading-relaxed`}>
                    Не отправляйте в чат данные банковских карт, паспортов, пароли и коды доступа.
                  </p>
                  <button data-usage-id="ChatScreen.button.9"
                    type="button"
                    onClick={handleAcceptPrivacyNotice}
                    className={`mt-2.5 px-3 py-1.5 rounded-lg border text-xs font-light transition-all duration-200 ${theme.border} ${theme.surfaceHover} ${theme.textSecondary} hover:opacity-90`}
                  >
                    Понятно
                  </button>
                </div>
              </div>
            )}

            {/* Guided prompt panel */}
            <div
              className={`overflow-hidden transition-all duration-300 ease-in-out ${
                guidedOpen ? 'max-h-64 opacity-100 mb-3' : 'max-h-0 opacity-0'
              }`}
            >
              <div className={`rounded-xl border ${theme.border} ${theme.surface} p-4`}>
                <div className="flex items-center justify-between mb-3">
                  <p className={`${theme.textMuted} text-xs font-light tracking-wide`}>
                    Выберите, с чего начать
                  </p>
                  <button data-usage-id="ChatScreen.button.10" onClick={() => setGuidedOpen(false)} className={`${theme.textMuted}`}>
                    <X className="w-3.5 h-3.5" strokeWidth={1.5} />
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {GUIDED_CATEGORIES.map((cat) => (
                    <button data-usage-id="ChatScreen.button.11"
                      key={cat.label}
                      onClick={() => insertGuidedPhrase(cat.phrase)}
                      className={`text-left px-3 py-2.5 rounded-lg border transition-all duration-150 ${theme.border} ${theme.surfaceHover} active:scale-[0.98]`}
                    >
                      <p className={`${theme.textSecondary} text-xs font-light leading-snug`}>
                        {cat.label}
                      </p>
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* "Don't know where to start" hint */}
            {isEmptyConversation && !guidedOpen && !inputValue && !showPrivacyNotice && (
              <div className="flex justify-center mb-3">
                <button data-usage-id="ChatScreen.button.12"
                  type="button"
                  onClick={() => setGuidedOpen(true)}
                  className={`
                    inline-flex items-center gap-2 px-4 py-2 rounded-full border transition-all duration-200
                    ${theme.border} ${theme.surface} ${theme.surfaceHover}
                    ${theme.textSecondary} text-xs font-light opacity-90 hover:opacity-100
                  `}
                >
                  <Feather className="w-3.5 h-3.5 opacity-75" strokeWidth={1.5} />
                  Не знаю, с чего начать
                </button>
              </div>
            )}

            {freeOver ? (
              <FreeEndPlate busy={sending} onTariffs={() => navigateTo('tariffs')} />
            ) : counter && counter.warn && !counter.unlimited && (
              <LowMessagesNotice counter={counter} />
            )}
            {user && <VoiceMinutesNotice userId={user.id} minutes={cloudVoice.minutes} />}
            {cloudVoice.paused && (
              <p role="status" className={`mb-2 px-1 text-xs font-light leading-relaxed ${theme.textSecondary}`}>{VOICE_PAUSED_TEXT}</p>
            )}
            {sendError && (
              <p className={`text-xs font-light mb-2 px-1 leading-relaxed ${theme.textSecondary}`} role="status">
                {sendError}
              </p>
            )}

            <SupportReport
              state={supportReport}
              onPress={() => {
                setSupportReport('sending');
                void reportSpendLimit().then((sent) => setSupportReport(sent ? 'sent' : 'failed'));
              }}
            />
            {fileNote && inputKind === 'file' && (
              <p role="status" className={`mb-2 px-1 text-xs font-light ${theme.textMuted}`}>{fileNote}</p>
            )}

            {voice.snapshot.errorCode && (
              <p className={`text-xs font-light mb-2 px-1 ${theme.textMuted}`} role="status">
                {voiceDictationErrorCopy(voice.snapshot.errorCode)}
              </p>
            )}

            {firstListenFor && cloudVoice.voiceNeedsChoice && (
              <VoiceFirstListenCard
                onChoose={() => {
                  setFirstListenFor(null);
                  setVoiceSheetOpen(true);
                }}
                onLater={() => {
                  const messageId = firstListenFor;
                  setFirstListenFor(null);
                  // Reading starts at once, inside the touch (the sound of a phone is allowed only then); the main voice is kept for the conversation.
                  cloudVoice.toggleListen(messageId);
                  void cloudVoice.chooseVoice(DEFAULT_VOICE_ID).catch(() => {});
                }}
                borderClass={theme.border}
                surfaceClass={theme.surface}
                textClass={theme.textSecondary}
                mutedClass={theme.textMuted}
              />
            )}

            {voiceSheetOpen && cloudVoice.voice.kind !== 'hidden' && (
              <VoiceChoiceSheet view={cloudVoice.voice} onChoose={cloudVoice.chooseVoice} onClose={closeVoiceSheet} />
            )}

            {voiceConsentOpen && voiceComposer === 'compose' && (
              <VoiceDownloadConsent
                sizeLabel={formatVoicePackageSize(VOICE_MODEL_TOTAL_BYTES)}
                onAccept={handleVoiceConsentAccept}
                onCancel={handleVoiceConsentCancel}
                borderClass={theme.border}
                surfaceClass={theme.surface}
                textClass={theme.textSecondary}
                mutedClass={theme.textMuted}
              />
            )}

            {imagesConsentOpen && (
              <ImagesConsentCard
                text={IMAGES_NOTICE_TEXT}
                onAccept={() => void acceptImagesConsent()}
                onCancel={declineImagesConsent}
                borderClass={theme.border}
                surfaceClass={theme.surface}
                textClass={theme.textSecondary}
                mutedClass={theme.textMuted}
              />
            )}

            {messageLengthHint(lengthState) && (
              <p
                className={`text-xs font-light mb-2 px-1 ${lengthState.tooLong ? 'text-[#c9806e]' : theme.textMuted}`}
                role="status"
              >
                {messageLengthHint(lengthState)}
              </p>
            )}

            {imagesEnabled && (attachedImages.length > 0 || imagePreparing) && (
              <div className="mb-2 flex flex-wrap gap-2 px-1" aria-label="Прикреплённые картинки">
                {attachedImages.map((image) => (
                  <div key={image.id} className={`relative h-16 w-16 overflow-hidden rounded-lg border ${theme.border}`}>
                    <img src={image.previewUrl} alt="Прикреплённая картинка" className="h-full w-full object-cover" />
                    <button data-usage-id="ChatScreen.button.13"
                      type="button"
                      onClick={() => removeImage(image.id)}
                      aria-label="Убрать картинку"
                      className="absolute right-0.5 top-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-black/55 text-white"
                    >
                      <X className="h-3 w-3" strokeWidth={2} />
                    </button>
                  </div>
                ))}
                {imagePreparing && (
                  <p className={`self-center text-xs font-light ${theme.textMuted}`} role="status">Готовлю картинку…</p>
                )}
              </div>
            )}

            {shortGate.open && !sending && (
              <ShortMessageNotice
                onAdd={(forGood) => { shortGate.close(forGood); inputRef.current?.focus(); }}
                onSend={(forGood) => { shortGate.close(forGood); void handleSend(true); }}
              />
            )}

            {/* Input field */}
            <div className={`flex items-end gap-0.5 rounded-xl px-1 py-2 border transition-colors duration-200 ${theme.inputBg} ${theme.inputBorder}`}>
              {voiceComposer === 'preparing' ? (
                <VoicePreparingBar
                  progress={voice.snapshot.prepareProgress}
                  onCancel={voice.stop}
                  textClass={theme.inputText}
                  mutedClass={theme.textMuted}
                />
              ) : voiceComposer === 'recording' ? (
                <div className="flex w-full flex-col gap-2">
                  <textarea
                    ref={inputRef}
                    value={inputValue}
                    readOnly
                    rows={1}
                    className={`chat-compose-input w-full bg-transparent outline-none resize-none font-light text-[15px] leading-relaxed ${theme.inputText}`}
                  />
                  <VoiceDictationBar
                    elapsedMs={voice.snapshot.elapsedMs}
                    level={voice.snapshot.level}
                    phase={voice.snapshot.phase}
                    onStop={voice.stop}
                    server={voice.onServer ? { remainingSeconds: cloudVoice.remainingSeconds, maxSeconds: cloudVoice.dictation.maxSeconds() } : null}
                    textClass={theme.inputText}
                    mutedClass={theme.textMuted}
                  />
                </div>
              ) : (
                <>
                  {!sending && (
                    <>
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept={imagesEnabled ? '.txt,.md,.docx,.pdf,image/*' : '.txt,.md,.docx,.pdf'}
                        multiple={imagesEnabled}
                        className="hidden"
                        onChange={handleFilePicked}
                      />
                      <button data-usage-id="ChatScreen.button.14"
                        type="button"
                        onClick={() => (has('fileAttachments') ? fileInputRef.current?.click() : openPaywall())}
                        disabled={fileReading || imagePreparing}
                        aria-label="Прикрепить файл"
                        title={imagesEnabled ? 'Прикрепить файл или картинку' : 'Прикрепить файл (.txt, .md, .docx, .pdf с текстом)'}
                        className={`flex h-10 w-8 shrink-0 items-center justify-center rounded-lg transition-all duration-200 disabled:opacity-50 ${theme.surface} ${theme.surfaceHover}`}
                      >
                        <span className="relative">
                          <Plus className={`h-5 w-5 ${theme.textPrimary}`} strokeWidth={1.5} />
                          {!has('fileAttachments') && (
                            <Lock className="absolute -right-2 -top-2 h-2.5 w-2.5 text-[#c9a96e]" strokeWidth={2} />
                          )}
                        </span>
                      </button>
                    </>
                  )}
                  <textarea
                    ref={inputRef}
                    value={inputValue}
                    onChange={handleInputChange}
                    placeholder={freeOver ? TRIAL_REPORT_COPY.closed : 'Напишите как есть…'}
                    readOnly={freeOver}
                    rows={1}
                    enterKeyHint="enter"
                    className={`chat-compose-input min-w-0 flex-1 bg-transparent px-1 py-2 outline-none resize-none font-light text-[15px] leading-relaxed ${theme.inputText} ${theme.inputPlaceholder}`}
                  />
                  {!sending && (
                    <button data-usage-id="voice.dictation.click"
                      type="button"
                      onClick={() => (has('voiceInput') ? handleVoicePress() : openPaywall())}
                      disabled={fileReading || imagePreparing || voiceConsentOpen || !canStartVoiceDictation({
                        sending,
                        phase: voice.snapshot.phase,
                      })}
                      aria-label="Начать голосовой ввод"
                      data-tour="dictation"
                      aria-expanded={voiceConsentOpen}
                      title={voice.snapshot.supported
                        ? 'Голосовой ввод'
                        : 'В этом браузере голосовой ввод пока недоступен'}
                      className={`flex h-10 w-8 shrink-0 items-center justify-center rounded-lg transition-all duration-200 disabled:opacity-50 ${theme.surface} ${theme.surfaceHover}`}
                    >
                      <span className="relative">
                        <Mic className={`h-5 w-5 ${theme.textPrimary}`} strokeWidth={1.5} />
                        {!has('voiceInput') && (
                          <Lock className="absolute -right-2 -top-2 h-2.5 w-2.5 text-[#c9a96e]" strokeWidth={2} />
                        )}
                      </span>
                    </button>
                  )}
                  {freeOver ? (
                    // The free messages are out: the arrow is closed from the moment the last one is sent. Once its
                    // reply has come, a press leads to the tariffs.
                    <button
                      type="button"
                      onClick={() => { if (!sending) { trackUsage({screen:'chat',action:'chat.send.blocked',outcome:'click'}); navigateTo('tariffs'); } }}
                      aria-label="Отправить"
                      aria-disabled="true"
                      data-closed-send
                      data-usage-id="ChatScreen.button.17"
                      className={`flex h-10 w-8 shrink-0 items-center justify-center rounded-lg opacity-40 ${theme.surface}`}
                    >
                      <span className="relative">
                        <Send className={`w-5 h-5 ${theme.textPrimary}`} strokeWidth={1.5} />
                        <Lock className="absolute -right-2 -top-2 h-2.5 w-2.5 text-[#c9a96e]" strokeWidth={2} />
                      </span>
                    </button>
                  ) : sending && canStop ? (
                    <button
                      type="button"
                      onClick={handleStop}
                      data-usage-id="chat.answer.stop"
                      aria-label="Остановить ответ"
                      className={`flex h-10 w-8 shrink-0 items-center justify-center rounded-lg transition-all duration-200 border border-[#c9a96e]/25 bg-[#c9a96e]/8 hover:bg-[#c9a96e]/14`}
                    >
                      <Square
                        className="w-3.5 h-3.5 text-[#c9a96e]/85"
                        strokeWidth={1.5}
                        fill="currentColor"
                      />
                    </button>
                  ) : sending ? (
                    <button
                      type="button"
                      disabled
                      aria-label="Стейси отвечает"
                      data-waiting
                      data-usage-id="chat.answer.pending"
                      className={`flex h-10 w-8 shrink-0 items-center justify-center rounded-lg ${theme.surface}`}
                    >
                      <span className={`h-3.5 w-3.5 animate-spin rounded-full border ${theme.spinnerBorder} ${theme.spinnerTop}`} />
                    </button>
                  ) : (
                    <button data-usage-id="chat.send.click"
                      type="button"
                      onClick={() => void handleSend()}
                      disabled={(!inputValue.trim() && attachedImages.length === 0) || lengthState.tooLong || fileReading || imagePreparing}
                      aria-label="Отправить"
                      className={`flex h-10 w-8 shrink-0 items-center justify-center rounded-lg transition-all duration-200 disabled:opacity-50 ${theme.surface} ${theme.surfaceHover}`}
                    >
                      <Send className={`w-5 h-5 ${theme.textPrimary}`} strokeWidth={1.5} />
                    </button>
                  )}
                </>
              )}
            </div>

          </div>
        </div>
      </div>

    </div>
  );
}

// ── Sub-components ────────────────────────────────────────────────────────────

function highlightSearchInText(text: string, query: string) {
  const q = query.trim();
  if (!q) return text;

  const lower = text.toLowerCase();
  const needle = q.toLowerCase();
  const parts: Array<string | JSX.Element> = [];
  let cursor = 0;
  let key = 0;

  while (cursor < text.length) {
    const idx = lower.indexOf(needle, cursor);
    if (idx === -1) {
      parts.push(text.slice(cursor));
      break;
    }
    if (idx > cursor) parts.push(text.slice(cursor, idx));
    parts.push(
      <mark
        key={key++}
        className="rounded-sm bg-[#c9a96e]/35 text-inherit px-0.5"
      >
        {text.slice(idx, idx + needle.length)}
      </mark>,
    );
    cursor = idx + needle.length;
  }

  return parts;
}

function MessageRow({
  msg,
  theme,
  index,
  animateEnter = false,
  searchQuery,
  isSearchMatch = false,
  isActiveSearchMatch = false,
  photoPreviews,
  conversationId,
  feedback = null,
  onFeedbackChange,
  listen,
}: {
  msg: Message;
  theme: ReturnType<typeof useTheme>['theme'];
  index: number;
  animateEnter?: boolean;
  searchQuery?: string;
  isSearchMatch?: boolean;
  isActiveSearchMatch?: boolean;
  /** Small previews of the pictures sent in this visit (not saved; after a reload only the description shows). */
  photoPreviews?: string[];
  /** Thumbs under a saved answer of Stacy: the conversation, the mark given so far, and what to do when it changes. */
  conversationId?: string;
  feedback?: FeedbackState | null;
  onFeedbackChange?: (messageId: string, next: FeedbackState | null) => void;
  /** «Слушать» under a saved answer, when the person may use it. */
  listen?: { phase: 'idle' | 'loading' | 'playing'; failed: boolean; notEnoughMinutes?: boolean; supportNeeded?: boolean; onPress(): void };
}) {
  if (!msg.content) return null;
  const isUser = msg.sender === 'user';
  const report = chatReport(msg.sender, msg.content);
  const delay = Math.min(index * 12, 100);
  const enterClass = animateEnter ? 'animate-msg-in' : '';
  const timestamp = formatMessageTime(msg.created_at);
  // A message with pictures is its typed text plus one description line per picture (photoBlocks.ts).
  const { text, photos } = isUser ? splitPhotoBlocks(msg.content) : { text: msg.content, photos: [] as string[] };
  const highlightClass =
    isActiveSearchMatch
      ? 'ring-1 ring-[#c9a96e]/55 rounded-2xl'
      : isSearchMatch
        ? 'ring-1 ring-[#c9a96e]/25 rounded-2xl'
        : '';

  if (isUser) {
    return (
      <div
        data-message-id={msg.id}
        className={`flex flex-col items-end ${enterClass} ${highlightClass}`}
        style={animateEnter ? { animationDelay: `${delay}ms` } : undefined}
      >
        <div className={`chat-user-bubble ${photos.length > 0 ? 'max-w-[92%] sm:max-w-[70%]' : 'max-w-[70%]'} px-5 py-3 rounded-2xl rounded-tr-sm ${theme.msgUserBg}`}>
          {text && (
            <p className={`${theme.msgUserText} font-light text-[15px] leading-[1.8] whitespace-pre-wrap break-words`}>
              {searchQuery && isSearchMatch ? highlightSearchInText(text, searchQuery) : text}
            </p>
          )}
          {photos.map((description, photoIndex) => (
            <div key={photoIndex} className={`${text || photoIndex > 0 ? 'mt-3' : ''} flex flex-col gap-2 sm:flex-row sm:items-start sm:gap-3`}>
              {photoPreviews?.[photoIndex] && (
                <img src={photoPreviews[photoIndex]} alt={`Фото ${photoIndex + 1}`} className="h-16 w-16 shrink-0 rounded-lg object-cover" />
              )}
              <div className="min-w-0">
                <p className={`${theme.msgUserText} flex items-center gap-1.5 text-[11px] font-light opacity-60`}>
                  <ImageIcon className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} />
                  Фото {photoIndex + 1}
                </p>
                <p className={`${theme.msgUserText} text-[13px] font-light leading-[1.6] opacity-85`}>{description}</p>
              </div>
            </div>
          ))}
        </div>
        <div className="mt-1 flex items-center gap-2">
          <CopyMessageButton kind="user" text={msg.content} mutedClass={theme.textMuted} />
          {timestamp && <span className={`text-[10px] font-light tabular-nums opacity-45 ${theme.textMuted}`}>{timestamp}</span>}
        </div>
      </div>
    );
  }

  const messageActions = <>
    {listen && <ListenButton {...listen} mutedClass={theme.textMuted} />}
    <CopyMessageButton kind="assistant" text={prepareAiDisplayText(msg.content)} mutedClass={theme.textMuted} />
    {timestamp && <span className={`text-[10px] font-light tabular-nums whitespace-nowrap opacity-45 ${theme.textMuted}`}>{timestamp}</span>}
  </>;

  return (
    <div
      data-message-id={msg.id}
      className={`${enterClass} ${highlightClass}`}
      style={animateEnter ? { animationDelay: `${delay}ms` } : undefined}
    >
      <div className="text-[15px] break-words">
        {report ? <ChatReportCard {...report}/> : searchQuery && isSearchMatch ? (
          <p className={`${contextBodyTextClass(theme)} font-light leading-[1.8] whitespace-pre-wrap break-words`}>
            {highlightSearchInText(msg.content, searchQuery)}
          </p>
        ) : (
          renderAiMessageBody(msg.content, aiMessageStyle(theme))
        )}
      </div>
      {conversationId && onFeedbackChange && canMarkMessage(msg) ? (
        <MessageFeedback
          conversationId={conversationId}
          messageId={msg.id}
          state={feedback}
          onChange={(next) => onFeedbackChange(msg.id, next)}
          deps={supabaseFeedbackDeps}
          theme={theme}
          actions={messageActions}
        />
      ) : <div className="mt-1 flex flex-wrap items-center gap-x-2">{messageActions}</div>}
    </div>
  );
}

function aiMessageStyle(theme: ReturnType<typeof useTheme>['theme']) {
  return { baseTextClass: contextBodyTextClass(theme) };
}

function StreamingMessage({
  revealedText,
  theme,
  isWaiting,
}: {
  revealedText: string;
  theme: ReturnType<typeof useTheme>['theme'];
  isWaiting: boolean;
}) {
  if (isWaiting) {
    return (
      <div className="pt-1">
        <TypingIndicator />
      </div>
    );
  }

  return (
    <div className="text-[15px] break-words min-h-[1.5rem]">
      {renderAiMessageBody(revealedText, aiMessageStyle(theme), { prepared: true })}
      <span
        className={`inline-block w-[1px] h-[13px] ml-[1px] -mt-1 align-middle animate-cursor-blink rounded-sm opacity-50 ${theme.textMuted}`}
      />
    </div>
  );
}

/** Floating card above the input bar — visible, one-tap dismiss or action. */
function CaptureNudgePanel({
  nudge,
  theme,
  onDismiss,
  onOpenNotes,
  onOpenMemory,
}: {
  nudge:
    | { kind: 'notes'; snippet: string; source: NotesCaptureSource }
    | { kind: 'memory_saved'; snippet: string };
  theme: ReturnType<typeof useTheme>['theme'];
  onDismiss: () => void;
  onOpenNotes: (snippet: string) => void;
  onOpenMemory: () => void;
}) {
  const isMemory = nudge.kind === 'memory_saved';
  const preview =
    !isMemory && nudge.snippet.trim().length > 0
      ? nudge.snippet.trim().slice(0, 120)
      : null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="animate-capture-chip-in rounded-2xl border border-[#c9a96e]/35 bg-[#c9a96e]/[0.14] px-4 py-3 shadow-[0_8px_32px_rgba(0,0,0,0.28)]"
      style={{
        backdropFilter: 'blur(14px)',
        WebkitBackdropFilter: 'blur(14px)',
      }}
    >
      <div className="flex items-start gap-3">
        <div className="shrink-0 mt-0.5 w-8 h-8 rounded-full bg-[#c9a96e]/15 border border-[#c9a96e]/25 flex items-center justify-center">
          {isMemory ? (
            <Brain className="w-4 h-4 text-[#c9a96e]" strokeWidth={1.5} />
          ) : (
            <Feather className="w-4 h-4 text-[#c9a96e]" strokeWidth={1.5} />
          )}
        </div>

        <div className="flex-1 min-w-0">
          <p className={`${theme.textPrimary} text-sm font-light leading-snug`}>
            {isMemory ? CAPTURE_NUDGE_COPY.memorySaved : CAPTURE_NUDGE_COPY.notesTitle}
          </p>
          {!isMemory && (
            <p className={`${theme.textMuted} text-xs font-light mt-0.5`}>
              {CAPTURE_NUDGE_COPY.notesHint}
            </p>
          )}
          {preview && (
            <p className={`${theme.textSecondary} text-xs font-light mt-2 leading-relaxed line-clamp-2`}>
              {preview}
            </p>
          )}
        </div>

        <button data-usage-id="ChatScreen.button.dismissCapture"
          type="button"
          onClick={onDismiss}
          aria-label={CAPTURE_NUDGE_COPY.dismissAria}
          className={`shrink-0 p-2 -mr-1 -mt-0.5 rounded-lg ${theme.textMuted} opacity-60 hover:opacity-100 transition-opacity`}
        >
          <X className="w-4 h-4" strokeWidth={1.5} />
        </button>
      </div>

      <div className="flex items-center gap-2 mt-3 pl-11">
        {isMemory ? (
          <button data-usage-id="ChatScreen.button.openCapturedMemory"
            type="button"
            onClick={onOpenMemory}
            className={`text-xs font-light px-3 py-1.5 rounded-lg border ${theme.border} ${theme.surface} ${theme.textSecondary} hover:opacity-100 opacity-90`}
          >
            {CAPTURE_NUDGE_COPY.memoryOpen}
          </button>
        ) : (
          <button data-usage-id="ChatScreen.button.openCapturedNote"
            type="button"
            onClick={() => onOpenNotes(nudge.snippet)}
            className={`text-xs font-light px-4 py-2 rounded-lg border border-[#c9a96e]/40 bg-[#c9a96e]/25 ${theme.btnText} hover:bg-[#c9a96e]/35 transition-colors`}
          >
            {CAPTURE_NUDGE_COPY.notesAction}
          </button>
        )}
        <button data-usage-id="ChatScreen.button.21"
          type="button"
          onClick={onDismiss}
          className={`text-xs font-light px-2 py-1.5 ${theme.textMuted} opacity-70 hover:opacity-100`}
        >
          Не сейчас
        </button>
      </div>
    </div>
  );
}

// Calm presence indicator — a single soft line, slow breathe
