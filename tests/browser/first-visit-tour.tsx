// The first-visit tour on real components, inside a small application of its own that has the screens the walk visits.
// ?start=main|chat  ?plan=free|basic|premium  ?empty=1 (an empty list)  ?size=100|115|130 (the size of the interface).
// The list of conversations, the «⋯» menu of a narrow screen, «Слушать», the size picker, the rows of the cabinet and the tour itself are
// the real ones. The rest of the header of the conversation, the cabinet, the notes and the dynamics are stand-ins with the same marks,
// because the real screens need the whole application; scripts/first-visit-tour-wiring.test.mjs keeps the marks of the real ones in step.
import React, { useCallback, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Activity, Brain, Feather, Gauge, MessageCircle, ScrollText } from 'lucide-react';
import { ConversationListScreen } from '../../src/components/screens/MainScreen';
import { MobileChatActions } from '../../src/components/chat/MobileChatActions';
import { ListenButton } from '../../src/components/chat/ListenButton';
import { CabinetRow } from '../../src/components/CabinetRow';
import { ScreenBackHeader, StickyScreenLayout } from '../../src/components/layout';
import { ROOM_COPY } from '../../src/lib/roomCopy';
import { CABINET_BACK_TEXT } from '../../src/lib/backLabels';
import { InterfaceSizePicker } from '../../src/components/InterfaceSizePicker';
import { FirstVisitTour } from '../../src/components/FirstVisitTour';
import { ThemeProvider, useTheme } from '../../src/context/ThemeContext';
import { createConversationClient, type ListedConversation } from '../../src/lib/conversationAccess';
import { PLANS, isFeatureAvailable, type PlanId } from '../../src/lib/plans';
import '../../src/index.css';

const owner = '11111111-1111-4111-8111-111111111111';
const query = new URLSearchParams(location.search);
const start = query.get('start') === 'chat' ? 'chat' : 'main';
const plan = (['free', 'basic', 'premium'].includes(query.get('plan') ?? '') ? query.get('plan') : 'premium') as PlanId;
const empty = query.get('empty') === '1';
if (query.get('size') && !sessionStorage.getItem('size-set')) {
  localStorage.setItem('staysee-interface-size', query.get('size')!);
  sessionStorage.setItem('size-set', '1');
}

const rowsFixture = (): ListedConversation[] => (empty ? [] : [1, 2].map((n) => ({
  id: `aaaaaaaa-aaaa-4aaa-8aaa-00000000000${n}`, user_id: owner, title: `Тестовая беседа ${n}`, is_active: true as const,
  created_at: '2026-12-01T10:00:00Z', last_message_at: '2026-12-01T10:00:00Z', can_read: true,
})));
const client = createConversationClient(async (name) => {
  if (name === 'list_my_conversations') return { data: rowsFixture(), error: null };
  if (name === 'load_conversation_last_messages') return { data: {}, error: null };
  return { data: false, error: { message: 'unexpected operation' } };
});

const has = (feature: Parameters<typeof isFeatureAvailable>[1]) => isFeatureAvailable(plan, feature);
const access = { dynamics: has('conversationDynamics'), monthSummary: has('monthSummary'), voiceInput: has('voiceInput'), voiceChoice: has('voiceChoice') };

type Screen = 'main' | 'profile' | 'chat' | 'conversation-notes' | 'conversation-dynamics';

function Back({ onBack }: { onBack: () => void }) {
  return <button type="button" aria-label="Назад" onClick={onBack} className="p-2">←</button>;
}

function Profile({ onBack }: { onBack: () => void }) {
  const { theme } = useTheme();
  const card = `rounded-xl border ${theme.surface} ${theme.border}`;
  // The real layout of the cabinet: a pinned header with the arrow and its words, the rows that scroll under it.
  return <StickyScreenLayout header={<ScreenBackHeader pinned onBack={onBack} title={ROOM_COPY.contextTitle} subtitle={ROOM_COPY.contextSubtitle}
    backLabel="К беседам" backText={CABINET_BACK_TEXT} backTour="cabinet-back" />}>
    <p className="mb-4 text-xs font-light">Вы вошли как <span className="break-all">person@example.com</span></p>
    <section className="mb-6 space-y-1.5" aria-label="Разделы и настройки" data-tour="cabinet-sections">
      <CabinetRow icon={Gauge} title="Тарифы и лимиты" theme={theme} cardClass={card} />
      <CabinetRow icon={Activity} title="Динамика бесед" theme={theme} cardClass={card} />
      <CabinetRow icon={Feather} title="Записки" theme={theme} cardClass={card} />
      <CabinetRow icon={Brain} title="Память бесед" theme={theme} cardClass={card} />
      <CabinetRow icon={MessageCircle} title="Как начать беседу" theme={theme} cardClass={card} />
      <CabinetRow icon={ScrollText} title="Документы" theme={theme} cardClass={card} trailing="expand" expanded={false} />
    </section>
    {[1, 2, 3, 4].map((n) => <section key={n} className={`${card} mb-4 px-4 py-6`}>Блок кабинета {n}: настройки, код приложения, выход, удаление.</section>)}
  </StickyScreenLayout>;
}

function Chat({ go }: { go: (screen: Screen) => void }) {
  const voiceOn = access.voiceChoice;
  return <div className="min-h-screen p-4">
    <div className="flex items-center gap-1">
      <span className="flex-1 truncate text-xs">Тестовая беседа</span>
      <MobileChatActions conversationId="c" ready={false} searchOpen={false} onSearch={() => {}} onMemory={() => {}}
        onDynamics={() => go('conversation-dynamics')} onNotes={() => go('conversation-notes')}
        memorySaved={false} notesNudge={false} voice={voiceOn ? { locked: false, onOpen: () => {} } : { locked: true, onOpen: () => {} }} />
      <div className="ml-auto hidden shrink-0 items-center gap-3 sm:flex">
        <InterfaceSizePicker compact />
        <button type="button" aria-label="Динамика" data-tour="dynamics" className="p-2" onClick={() => go('conversation-dynamics')}>Дин</button>
        <button type="button" aria-label="Записки себе" data-tour="notes" className="p-2" onClick={() => go('conversation-notes')}>Зап</button>
        {voiceOn && <button type="button" aria-label="Голос" data-tour="voice-choice" className="p-2">Гол</button>}
      </div>
    </div>
    <div className="my-24">
      <p>Ответ Стейси.</p>
      {voiceOn && <ListenButton phase="idle" failed={false} onPress={() => {}} mutedClass="opacity-70" />}
    </div>
    <div className="fixed inset-x-4 bottom-4 flex items-center gap-2">
      <textarea className="flex-1" rows={1} aria-label="Сообщение" />
      {access.voiceInput && <button type="button" aria-label="Начать голосовой ввод" data-tour="dictation" className="p-2">Мик</button>}
      <button type="button" aria-label="Отправить" className="p-2">Отп</button>
    </div>
  </div>;
}

function App() {
  const [screen, setScreen] = useState<Screen>(start);
  const history = useRef<Screen[]>([]);
  const [rows, setRows] = useState<ListedConversation[]>([]);
  const go = useCallback((next: Screen) => { history.current.push(screen); setScreen(next); }, [screen]);
  const back = useCallback(() => { setScreen(history.current.pop() ?? 'main'); }, []);
  return <>
    {screen === 'main' && <ConversationListScreen userId={owner} tier={plan} planLoaded maxConversations={PLANS[plan].maxConversations ?? 3}
      conversations={rows} setConversations={setRows} client={client} setMessages={() => {}}
      navigateTo={((next: string) => go(next === 'profile' ? 'profile' : 'chat')) as never} />}
    {screen === 'profile' && <Profile onBack={back} />}
    {screen === 'chat' && <Chat go={go} />}
    {screen === 'conversation-notes' && <div className="p-4"><Back onBack={back} /><p>Записки</p>
      <button type="button" aria-label="Выписать записку" data-tour="notes-add" className="mt-8 h-14 w-14 rounded-full border">+</button></div>}
    {screen === 'conversation-dynamics' && <div className="p-4"><Back onBack={back} /><p>Динамика</p>
      <button type="button" data-tour="dynamics-create" className="mt-4 w-full rounded-lg border px-4 py-3">Создать динамику недели</button></div>}
    <FirstVisitTour userId={owner} screen={screen} ready access={access} goBack={back} />
  </>;
}

createRoot(document.getElementById('root')!).render(<ThemeProvider><App /></ThemeProvider>);
