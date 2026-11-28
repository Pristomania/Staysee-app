import { useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ShortMessageNotice } from '../../src/components/chat/ShortMessageNotice';
import { ThemeProvider } from '../../src/context/ThemeContext';
import { useShortMessageGate } from '../../src/hooks/useShortMessageGate';
import '../../src/index.css';

// The question before a very short message, wired the way the chat wires it. The result lands in window.__shortResult.

const sent: string[] = [];
let unlimited = false;

function Composer() {
  const [text, setText] = useState('');
  const [conversation, setConversation] = useState('one');
  const field = useRef<HTMLTextAreaElement>(null);
  const gate = useShortMessageGate({ userId: 'browser-check', conversationId: conversation, text, pictures: 0, counter: { unlimited, available: 20 } });
  function send(confirmed = false) {
    if (!text.trim() || gate.holds(confirmed)) return;
    sent.push(text.trim());
    setText('');
  }
  return (
    <div className="p-4">
      {gate.open && <ShortMessageNotice onAdd={(forGood) => { gate.close(forGood); field.current?.focus(); }} onSend={(forGood) => { gate.close(forGood); send(true); }} />}
      <textarea ref={field} value={text} onChange={(event) => setText(event.target.value)} className="text-black" />
      <button type="button" data-send onClick={() => send()}>send</button>
      <button type="button" data-other onClick={() => setConversation('two')}>other</button>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<ThemeProvider><Composer /></ThemeProvider>);

const pause = () => new Promise((resolve) => setTimeout(resolve, 100));
const field = () => document.querySelector('textarea')!;
const notice = () => document.querySelector('[data-short-message]');
const click = async (selector: string) => { document.querySelector<HTMLButtonElement>(selector)!.click(); await pause(); };
const answer = async (label: string) => {
  [...notice()!.querySelectorAll('button')].find((b) => b.textContent === label)!.click();
  await pause();
};
async function type(value: string) {
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(field(), value);
  field().dispatchEvent(new Event('input', { bubbles: true }));
  await pause();
}
const check = (yes: unknown, message: string) => { if (!yes) throw Error(message); };

async function run() {
  const passed: string[] = [];
  const done = (value: unknown) => { (window as unknown as { __shortResult: unknown }).__shortResult = value; };
  try {
    localStorage.clear();
    await pause();
    await type('ага');
    check(!notice(), 'вопрос до нажатия');
    await click('[data-send]');
    check(notice() && sent.length === 0, 'ушло без вопроса');
    if (location.search.includes('hold')) return done({ ok: true, held: true });
    await click('[data-send]');
    check(notice() && sent.length === 0, 'второе нажатие отправило само');
    passed.push('короткое не уходит без ответа');

    await answer('Дописать');
    check(!notice() && sent.length === 0 && field().value === 'ага' && document.activeElement === field(), 'дописать');
    passed.push('«Дописать» возвращает в поле, текст на месте');

    await click('[data-send]'); await answer('Отправить');
    check(!notice() && sent.join() === 'ага' && field().value === '', 'отправить');
    passed.push('«Отправить» отправляет один раз');

    await type('да'); await click('[data-send]'); await type('да, пожалуй');
    check(!notice(), 'вопрос не убрался при дописывании');
    await type('да'); check(!notice(), 'вопрос вернулся без нажатия');
    passed.push('дописывание убирает вопрос');

    await click('[data-send]'); await click('[data-other]');
    check(!notice(), 'вопрос перешёл в другую беседу');
    passed.push('в другой беседе вопроса нет');

    await type('длинное сообщение'); await click('[data-send]');
    check(sent.at(-1) === 'длинное сообщение', 'обычное не ушло');
    passed.push('обычное уходит сразу');

    unlimited = true; await type('ок'); await click('[data-send]');
    check(notice() && sent.at(-1) !== 'ок', 'на безлимите нет вопроса');
    await answer('Отправить'); check(sent.at(-1) === 'ок', 'на безлимите не отправилось');
    passed.push('на безлимите тоже спрашивает');

    unlimited = false; await type('угу'); await click('[data-send]');
    const before = sent.length;
    notice()!.querySelector('input')!.click(); await pause();
    check(notice() && sent.length === before, 'галочка сама отправила');
    await answer('Отправить');
    check(sent.length === before + 1 && sent.at(-1) === 'угу', 'отправить с галочкой');
    await type('да'); await click('[data-send]');
    check(!notice() && sent.at(-1) === 'да', 'напомнил снова');
    check(localStorage.getItem('staysee:short-message-muted:browser-check') === 'yes', 'не запомнено на устройстве');
    passed.push('«Больше не напоминать» запоминается');
    done({ ok: true, passed });
  } catch (error) {
    done({ ok: false, passed, error: String(error) });
  }
}
void run();
