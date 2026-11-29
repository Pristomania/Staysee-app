import { useLayoutEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { composerMaxHeight, resizeChatComposer } from '../../src/lib/chatComposerLayout';
import '../../src/index.css';

// The box of the chat (its classes and its sizing) with a long dictated text, in a real browser at a phone size.
// The result lands in window.__composerResult.

const LONG = Array.from({ length: 40 }, (_, i) => `Это предложение номер ${i + 1} из надиктованного рассказа о том, как прошёл день.`).join(' ');

function Box() {
  const [text, setText] = useState('');
  const field = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => { resizeChatComposer(field.current); }, [text]);
  return (
    <div style={{ position: 'fixed', left: 0, right: 0, bottom: 0, background: '#16221d', padding: 12 }}>
      <div className="flex items-end gap-2 rounded-xl border border-white/10 px-3 py-2.5">
        <textarea
          ref={field}
          value={text}
          onChange={(event) => { setText(event.target.value); resizeChatComposer(field.current); }}
          rows={1}
          className="chat-compose-input flex-1 bg-transparent py-2 outline-none resize-none font-light text-[15px] leading-relaxed text-white"
        />
        <button type="button" className="h-10 w-10 shrink-0 rounded-lg border border-white/10 text-white">→</button>
      </div>
      <button type="button" data-long onClick={() => setText(LONG)} hidden>long</button>
      <button type="button" data-empty onClick={() => setText('')} hidden>empty</button>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<Box />);

const pause = () => new Promise((resolve) => setTimeout(resolve, 200));
const field = () => document.querySelector('textarea')!;
const press = async (selector: string) => { document.querySelector<HTMLButtonElement>(selector)!.click(); await pause(); };
const check = (yes: unknown, message: string) => { if (!yes) throw Error(message); };

async function run() {
  const done = (value: unknown) => { (window as unknown as { __composerResult: unknown }).__composerResult = value; };
  try {
    await pause();
    const oneLine = field().offsetHeight;
    await press('[data-long]');
    const cap = composerMaxHeight(window.visualViewport?.height ?? innerHeight);
    const grown = field().offsetHeight;
    check(grown === cap && grown >= 120, `высота ${grown}, ожидали ${cap}`);
    check(getComputedStyle(field()).maxHeight === 'none', 'старый предел остался в стиле');
    field().focus();
    field().scrollTop = 200;
    field().setSelectionRange(600, 600);
    const before = field().scrollTop;
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(field(), `${LONG.slice(0, 600)}!${LONG.slice(600)}`);
    field().setSelectionRange(601, 601);
    field().scrollTop = before;
    field().dispatchEvent(new Event('input', { bubbles: true }));
    await pause();
    check(Math.abs(field().scrollTop - before) <= 1, `при правке в середине прокрутка уехала: ${before} → ${field().scrollTop}`);
    if (location.search.includes('hold')) return done({ ok: true, held: true, grown });
    await press('[data-empty]');
    check(field().offsetHeight === oneLine, 'после отправки окошко не вернулось к одной строке');
    done({ ok: true, viewport: [innerWidth, innerHeight], oneLine, grown });
  } catch (error) {
    done({ ok: false, error: String(error) });
  }
}
void run();
