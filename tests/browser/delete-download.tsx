import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ConversationListScreen } from '../../src/components/screens/MainScreen';
import { ConfirmedDelete } from '../../src/components/ConfirmedDelete';
import { ThemeProvider } from '../../src/context/ThemeContext';
import { createConversationClient, type ListedConversation } from '../../src/lib/conversationAccess';
import '../../src/index.css';

// The real conversation list with a controlled database: three buttons on deletion, the file of a closed conversation,
// and nothing deleted when the file could not be made. The result lands in window.__deleteResult.

const owner = '11111111-1111-4111-8111-111111111111';
const id = (n: number) => `aaaaaaaa-aaaa-4aaa-8aaa-${String(n).padStart(12, '0')}`;
let stored: ListedConversation[] = [];
let failExport = false;
const asked: string[] = [];
const saved: Array<{ name: string; text: string }> = [];

const client = createConversationClient(async (name, args) => {
  const target = String(args.p_conversation_id ?? '');
  if (name === 'list_my_conversations') return { data: stored.map((row) => ({ ...row })), error: null };
  if (name === 'load_conversation_last_messages') return { data: {}, error: null };
  asked.push(`${name}:${target.slice(-1)}`);
  if (name === 'export_my_conversation') {
    if (failExport) return { data: null, error: { message: 'network' } };
    const row = stored.find((r) => r.id === target);
    return { data: { title: row?.title ?? '', messages: [{ sender: 'user', content: `сообщение ${target.slice(-1)} 💛`, createdAt: '2026-11-20T10:00:00Z' }], facts: [], sharedFacts: [] }, error: null };
  }
  if (name === 'delete_my_conversation') { stored = stored.filter((r) => r.id !== target); return { data: true, error: null }; }
  return { data: false, error: { message: 'unexpected' } };
});

// The browser's download is watched instead of letting it write files.
const blobs = new Map<string, Blob>();
const makeUrl = URL.createObjectURL.bind(URL);
URL.createObjectURL = (blob: Blob | MediaSource) => { const url = makeUrl(blob); blobs.set(url, blob as Blob); return url; };
HTMLAnchorElement.prototype.click = function click(this: HTMLAnchorElement) {
  if (!this.download) return;
  const name = this.download;
  const entry = { name, text: '' };
  saved.push(entry);
  void blobs.get(this.href)?.text().then((text) => { entry.text = text; });
};

let freeRuns = 0;
let reset: (free: boolean) => void = () => {};

function Harness() {
  const [rows, setRows] = useState<ListedConversation[]>([]);
  const [key, setKey] = useState(0);
  const [free, setFree] = useState(false);
  reset = (isFree: boolean) => {
    stored = [1, 2].map((n) => ({ id: id(n), user_id: owner, title: `Беседа ${n}`, is_active: true as const, created_at: '2026-01-01T00:00:00Z', last_message_at: '2026-02-01T00:00:00Z', can_read: !isFree || n === 1 }));
    failExport = false; asked.length = 0; saved.length = 0; setRows([]); setFree(isFree); setKey((k) => k + 1);
  };
  return (
    <>
      <div id="fixture">
        <ConversationListScreen key={key} userId={owner} tier={free ? 'free' : 'basic'} planLoaded maxConversations={free ? 1 : 3}
          navigateTo={() => {}} setMessages={() => {}} conversations={rows} setConversations={(next) => setRows(next as ListedConversation[])} client={client} />
      </div>
      <div id="data">
        <ConfirmedDelete hint="Проверка" buttonLabel="Удалить данные" doneText="Готово" onDownload={async () => true} onRun={async () => { freeRuns += 1; return true; }} />
      </div>
    </>
  );
}

createRoot(document.getElementById('root')!).render(<ThemeProvider><Harness /></ThemeProvider>);

const pause = (ms = 120) => new Promise((resolve) => setTimeout(resolve, ms));
const buttons = (scope = '#fixture') => [...document.querySelectorAll<HTMLButtonElement>(`${scope} button`)];
const press = async (label: string, scope = '#fixture') => {
  const button = buttons(scope).find((b) => b.textContent?.trim() === label || b.getAttribute('aria-label') === label);
  if (!button || button.disabled) throw Error(`нет кнопки: ${label}`);
  button.click();
  await pause();
};
const dialog = () => document.querySelector('[role="dialog"]');
const check = (yes: unknown, message: string) => { if (!yes) throw Error(message); };

async function run() {
  const passed: string[] = [];
  try {
    await pause(300); reset(false); await pause();
    // With ?hold the page stops on the open question, to be looked at.
    if (location.search.includes('hold')) {
      await press('Меню беседы «Беседа 2»'); await press('Удалить'); await pause(600);
      (window as unknown as { __deleteResult: unknown }).__deleteResult = { ok: true, held: true };
      return;
    }
    await press('Меню беседы «Беседа 2»'); await press('Удалить');
    const labels = [...dialog()!.querySelectorAll('button')].map((b) => b.textContent?.trim());
    check(JSON.stringify(labels) === JSON.stringify(['Скачать и удалить', 'Удалить', 'Отмена']), `три кнопки: ${labels}`);
    const box = dialog()!.querySelector('[data-delete="download"]')!.getBoundingClientRect();
    check(box.right <= innerWidth && box.left >= 0, 'кнопка не помещается');
    passed.push('три кнопки при удалении');

    await press('Отмена');
    check(!dialog() && stored.length === 2 && asked.length === 0, 'отмена что-то сделала');
    passed.push('отмена ничего не делает');

    await press('Меню беседы «Беседа 2»'); await press('Удалить'); failExport = true; await press('Скачать и удалить');
    check(stored.length === 2 && saved.length === 0, 'удалено без файла');
    check(dialog()!.textContent?.includes('Ничего не удалено'), 'сбой не объяснён');
    passed.push('сбой скачивания ничего не удаляет');

    failExport = false; await press('Скачать и удалить');
    check(saved.length === 1 && saved[0].text.includes('сообщение 2 💛'), `файл: ${saved[0]?.text}`);
    check(saved[0].name.includes('Беседа 2') && saved[0].name.endsWith('.txt'), saved[0].name);
    check(stored.length === 2, 'удалено до подтверждения');
    check(dialog()!.textContent?.includes('Проверьте, что он сохранился'), 'нет проверки файла');
    await press('Скачать ещё раз'); check(saved.length === 2, 'повторное скачивание');
    await press('Удалить');
    check(stored.length === 1 && !dialog(), 'не удалено после подтверждения');
    passed.push('скачать, проверить, удалить');

    reset(false); await pause(); await press('Меню беседы «Беседа 1»'); await press('Удалить'); await press('Удалить');
    check(stored.length === 1 && saved.length === 0, 'простое удаление');
    passed.push('удалить без скачивания');

    reset(true); await pause(); await press('Меню беседы «Беседа 2»'); await press('Скачать');
    check(saved.length === 1 && saved[0].text.includes('сообщение 2'), 'закрытая беседа не скачалась');
    check(stored.length === 2, 'скачивание удалило');
    passed.push('закрытая беседа скачивается из меню');

    await press('Удалить данные', '#data'); await press('Скачать беседы и удалить', '#data');
    check(freeRuns === 0, 'данные удалены до подтверждения');
    await press('Да, удалить', '#data'); check(freeRuns === 1, 'данные не удалены');
    passed.push('удаление данных: скачать, затем удалить');
    (window as unknown as { __deleteResult: unknown }).__deleteResult = { ok: true, passed };
  } catch (error) {
    (window as unknown as { __deleteResult: unknown }).__deleteResult = { ok: false, passed, error: String(error) };
  }
}
void run();
