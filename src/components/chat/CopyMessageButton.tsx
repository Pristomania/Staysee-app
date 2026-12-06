import { useTheme } from '../../context/ThemeContext';
import { useEffect, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { startUsageOperation } from '../../lib/productUsage/runtime';

export function CopyMessageButton({ text, mutedClass, kind }: { text: string; mutedClass: string; kind:'user'|'assistant' }) {
  const { themeName } = useTheme();
  const [status, setStatus] = useState<'idle' | 'copied' | 'failed'>('idle');
  useEffect(() => {
    if (status === 'idle') return;
    const timer = window.setTimeout(() => setStatus('idle'), 2500);
    return () => window.clearTimeout(timer);
  }, [status]);
  async function copy() {
    const finish = startUsageOperation(kind==='assistant'?'chat.copy.assistant':'chat.copy.user');
    try {
      await navigator.clipboard.writeText(text);
      finish('success');
      setStatus('copied');
    } catch {
      finish('error');
      setStatus('failed');
    }
  }
  return (
    <span className="inline-flex items-center gap-1">
      <button data-usage-id="CopyMessageButton.button.1" type="button" onClick={() => void copy()} aria-label="Скопировать сообщение" title={status === 'copied' ? 'Скопировано' : 'Скопировать сообщение'}
        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-md ${mutedClass} hover:opacity-80 focus-visible:outline focus-visible:outline-1 ${themeName === 'light' ? 'focus-visible:outline-[#8a7355]' : 'focus-visible:outline-[#c9a96e]'}`}>
        {status === 'copied' ? <Check className="h-3.5 w-3.5" aria-hidden /> : <Copy className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden />}
      </button>
      <span role="status" className={status === 'failed' ? `text-xs ${mutedClass}` : 'sr-only'}>
        {status === 'copied' ? 'Скопировано' : status === 'failed' ? 'Не удалось скопировать. Попробуй ещё раз.' : ''}
      </span>
    </span>
  );
}
