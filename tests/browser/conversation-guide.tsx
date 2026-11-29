import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ThemeProvider, useTheme, type ThemeName } from '../../src/context/ThemeContext';
import { AppProvider, useApp } from '../../src/context/AppContext';
import { isAppHistoryState } from '../../src/lib/appHistory';
import { ConversationGuideContent } from '../../src/components/screens/ConversationGuideScreen';
import '../../src/index.css';

const settle = () => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
export function Harness() {
  const { setTheme } = useTheme();
  const [result, setResult] = useState('Не проверено');
  const { currentScreen, navigateTo, navigateBack, replaceNavigation, applyHistoryState } = useApp();
  const [key, setKey] = useState(0);
  useEffect(() => {
    const pop = (event: PopStateEvent) => { if (isAppHistoryState(event.state)) applyHistoryState(event.state); };
    window.addEventListener('popstate', pop);
    return () => window.removeEventListener('popstate', pop);
  }, [applyHistoryState]);
  async function check() {
    try {
      for (const theme of ['light', 'deep', 'mist'] as ThemeName[]) {
        setKey(k => k + 1); setTheme(theme); await settle();
        replaceNavigation('profile'); navigateTo('conversation-guide'); await settle();
        const root = document.querySelector('#fixture')!;
        const button = (label: string) => {
          const found = [...root.querySelectorAll('button')].find(b => b.textContent?.trim().replace(/\.$/, '') === label.replace(/\.$/, ''));
          if (!found) throw new Error('Нет кнопки: ' + label);
          return found;
        };
        if (root.querySelector('textarea')) throw new Error('Пример открыт до выбора');
        const topics = [...root.querySelectorAll('[data-guide-topic]')];
        if (topics[6]?.getAttribute('data-guide-topic') !== 'everyday') throw new Error('Позитивный блок не в середине');
        if (topics.some(t => !t.querySelector('h2 button svg[data-guide-icon]'))) throw new Error('Не у всех тем есть значки');
        if (getComputedStyle(topics[0]).borderTopColor !== getComputedStyle(topics[6]).borderTopColor) throw new Error('Позитивная тема выделена постоянно');
        (topics[0].querySelector('button') as HTMLButtonElement).click(); await settle();
        button('Выходной прошёл, а отдыха будто не было').click(); await settle();
        const input = root.querySelector('textarea')!;
        if (!input.value.startsWith('Выходной прошёл')) throw new Error('Не тот пример');
        if (document.activeElement === input) throw new Error('Редактор открывает клавиатуру без запроса');
        const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
        setter.call(input, 'Мои слова'); input.dispatchEvent(new Event('input', { bubbles: true })); await settle();
        (root.querySelector('button[aria-label="К ситуациям"]') as HTMLButtonElement).click(); await settle();
        if (!root.querySelector('[data-guide-detail="tired"]')) throw new Error('Верхняя стрелка пропускает ситуации темы');
        button('Выходной прошёл, а отдыха будто не было').click(); await settle();
        if (root.querySelector('textarea')!.value !== 'Мои слова') throw new Error('Верхняя стрелка потеряла правку');
        if (!button('← Предыдущая тема').disabled) throw new Error('На первой теме доступна предыдущая');
        button('Следующая тема →').click(); await settle();
        if (!root.querySelector('[data-guide-detail="worries"]') || root.querySelector('textarea')) throw new Error('Следующая тема не открыла свои ситуации');
        button('← Предыдущая тема').click(); await settle();
        if (!root.querySelector('[data-guide-detail="tired"]')) throw new Error('Не вернулись к предыдущей теме');
        for (let index = 1; index < topics.length; index += 1) {
          button('Следующая тема →').click(); await settle();
          if (index === 6 && !root.querySelector('[data-guide-detail="everyday"]')) throw new Error('Навигация пропускает позитивную тему');
        }
        if (!root.querySelector('[data-guide-detail="support"]') || !button('Следующая тема →').disabled) throw new Error('Граница последней темы не соблюдена');
        for (let index = topics.length - 1; index > 0; index -= 1) {
          button('← Предыдущая тема').click(); await settle();
        }
        button('Выходной прошёл, а отдыха будто не было').click(); await settle();
        if (root.querySelector('textarea')!.value !== 'Мои слова') throw new Error('Переход по темам потерял правку');
        button('К ситуациям').click(); await settle();
        button('Выходной прошёл, а отдыха будто не было').click(); await settle();
        if (root.querySelector('textarea')!.value !== 'Мои слова') throw new Error('Потеряна правка');
        Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async () => { throw new Error('denied'); } } });
        button('Скопировать').click(); await settle();
        if (!root.textContent?.includes('Не удалось скопировать')) throw new Error('Нет объяснения отказа буфера');
        let copied = '';
        Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (text: string) => { copied = text; } } });
        button('Скопировать').click(); await settle();
        if (copied !== 'Мои слова' || !root.textContent?.includes('Текст скопирован')) throw new Error('Скопирован не отредактированный текст');
        let rejectOld: (reason: Error) => void = () => {};
        let attempts = 0;
        Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async () => {
          attempts += 1;
          if (attempts === 1) await new Promise<void>((_resolve, reject) => { rejectOld = reject; });
        } } });
        button('Скопировать').click(); await settle();
        button('Скопировать').click(); await settle();
        rejectOld(new Error('old attempt failed')); await settle();
        if (!root.textContent?.includes('Текст скопирован')) throw new Error('Устаревшая попытка затёрла успех копирования');
        setter.call(root.querySelector('textarea'), ''); root.querySelector('textarea')!.dispatchEvent(new Event('input', { bubbles: true })); await settle();
        if (!button('Скопировать').disabled) throw new Error('Пустой текст можно скопировать');
        if (document.documentElement.scrollWidth > window.innerWidth + 1) throw new Error('Горизонтальная прокрутка');
        button('К беседам').click(); await settle();
        if (document.querySelector('output[aria-label="Экран перехода"]')?.textContent !== 'main') throw new Error('Не открыт список бесед');
        button('К ситуациям').click(); await settle();
        button('К темам').click(); await settle();
        (root.querySelector('[data-guide-topic="feelings"] button') as HTMLButtonElement).click(); await settle();
        const late = button('Обида вроде на один случай, но вспоминается сразу всё');
        late.scrollIntoView(); await settle(); late.click(); await settle();
        const heading = root.querySelector<HTMLElement>('#guide-example-title')!;
        if (heading.getBoundingClientRect().top < 0 || heading.getBoundingClientRect().top > window.innerHeight) throw new Error('Пример открыт за экраном');
        button('К ситуациям').click(); await settle();
        if (document.activeElement?.textContent?.replace(/\.$/, '') !== 'Обида вроде на один случай, но вспоминается сразу всё') throw new Error('Не восстановлена выбранная ситуация');
        button('К темам').click(); await settle();
        replaceNavigation('profile'); navigateTo('conversation-guide'); await settle();
        (root.querySelector('button[aria-label="В контекст"]') as HTMLButtonElement).click(); await settle();
        await new Promise(resolve => setTimeout(resolve, 100));
        if (document.querySelector('output[aria-label="Экран перехода"]')?.textContent !== 'profile') throw new Error('Не открыт контекст');
        button('Не знаю, с чего начать').click(); await settle();
        if (!button('← Предыдущая тема').disabled) throw new Error('У свободного начала есть предыдущая тема');
        button('Следующая тема →').click(); await settle();
        if (!root.querySelector('[data-guide-detail="tired"]')) throw new Error('Свободное начало не ведёт к первой теме');
        button('К темам').click(); await settle();
        navigateTo('conversation-guide'); await settle(); window.history.back();
        await new Promise(resolve => setTimeout(resolve, 100));
        if (document.querySelector('output[aria-label="Экран перехода"]')?.textContent !== 'profile') throw new Error('Назад браузера не вернул в контекст');
      }
      setResult('PASS: три темы, порядок блока, выбор, правки, возврат, отказ и успех копирования, пустой текст, ширина, переход к беседам');
    } catch (error) { setResult('FAIL: ' + String(error)); }
  }
  return <><aside className="p-2 flex flex-wrap gap-3 text-sm">
    <button onClick={() => void check()}>Проверить раздел</button>
    {(['light', 'deep', 'mist'] as ThemeName[]).map(t => <button key={t} onClick={() => setTheme(t)}>{t}</button>)}
    <output aria-label="Результат проверки">{result}</output><output aria-label="Экран перехода">{currentScreen}</output>
  </aside><div id="fixture"><ConversationGuideContent key={key} onBack={navigateBack} onConversations={() => navigateTo('main')} /></div></>;
}
createRoot(document.getElementById('root')!).render(<ThemeProvider><AppProvider><Harness /></AppProvider></ThemeProvider>);
