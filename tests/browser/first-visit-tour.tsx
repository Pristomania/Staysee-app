// The first-visit tour on real components. ?part=list mounts the real list of conversations; ?part=chat mounts the real «⋯» menu and the
// real «Слушать» button next to stand-ins for the buttons of the conversation header (the real header sits in ChatScreen, which needs the
// whole application; scripts/first-visit-tour-wiring.test.mjs keeps the marks of the real screen in step). ?plan=free|basic|premium.
import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ConversationListScreen } from '../../src/components/screens/MainScreen';
import { MobileChatActions } from '../../src/components/chat/MobileChatActions';
import { ListenButton } from '../../src/components/chat/ListenButton';
import { FirstVisitTour } from '../../src/components/FirstVisitTour';
import { ThemeProvider } from '../../src/context/ThemeContext';
import { createConversationClient, type ListedConversation } from '../../src/lib/conversationAccess';
import { PLANS, isFeatureAvailable, type PlanId } from '../../src/lib/plans';
import '../../src/index.css';

const owner = '11111111-1111-4111-8111-111111111111';
const query = new URLSearchParams(location.search);
const part = query.get('part') === 'chat' ? 'chat' : 'list';
const plan = (['free', 'basic', 'premium'].includes(query.get('plan') ?? '') ? query.get('plan') : 'premium') as PlanId;
const empty = query.get('empty') === '1';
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

function List() {
  const [rows, setRows] = useState<ListedConversation[]>([]);
  return <ConversationListScreen firstVisitTour userId={owner} tier={plan} planLoaded maxConversations={PLANS[plan].maxConversations ?? 3}
    conversations={rows} setConversations={setRows} client={client} navigateTo={() => {}} setMessages={() => {}} />;
}

function Chat() {
  const voiceOn = access.voiceChoice;
  return <div className="min-h-screen p-4">
    <div className="flex items-center gap-1">
      <span className="flex-1 truncate text-xs">Тестовая беседа</span>
      <MobileChatActions conversationId="c" ready={false} searchOpen={false} onSearch={() => {}} onMemory={() => {}} onDynamics={() => {}} onNotes={() => {}}
        memorySaved={false} notesNudge={false} voice={voiceOn ? { locked: false, onOpen: () => {} } : { locked: true, onOpen: () => {} }} />
      <div className="ml-auto hidden shrink-0 items-center gap-3 sm:flex">
        <button type="button" aria-label="Динамика" data-tour="dynamics" className="p-2">Дин</button>
        <button type="button" aria-label="Записки себе" data-tour="notes" className="p-2">Зап</button>
        {voiceOn && <button type="button" aria-label="Голос" data-tour="voice-choice" className="p-2">Гол</button>}
      </div>
    </div>
    <div className="my-24">
      <p>Ответ Стейси.</p>
      {voiceOn && <ListenButton phase="idle" failed={false} onPress={() => {}} mutedClass="opacity-70" />}
    </div>
    <div className="fixed inset-x-4 bottom-4 flex items-center gap-2">
      <textarea className="flex-1" rows={1} aria-label="Сообщение" />
      <button type="button" aria-label="Начать голосовой ввод" data-tour="dictation" className="p-2">Мик</button>
      <button type="button" aria-label="Отправить" className="p-2">Отп</button>
    </div>
    <FirstVisitTour part="chat" userId={owner} ready access={access} />
  </div>;
}

createRoot(document.getElementById('root')!).render(<ThemeProvider>{part === 'list' ? <List /> : <Chat />}</ThemeProvider>);
