import { useEffect, useId, useRef, useState } from 'react';
import { Activity, Brain, Feather, Lock, MoreHorizontal, Search, User, Volume2 } from 'lucide-react';
import { useTheme } from '../../context/ThemeContext';
import { DYNAMICS_COPY } from '../../lib/dynamicsCopy';
import { REFLECTION_COPY } from '../../lib/reflectionCopy';
import { VOICE_CHOICE_COPY } from '../../lib/voice/voiceChoiceView';
import { DynamicsReadyIndicator } from '../DynamicsReadyBell';
import { EmergencyHelpButton } from '../EmergencyHelpButton';
import { InterfaceSizePicker } from '../InterfaceSizePicker';

export function MobileChatActions({ conversationId, ready, searchOpen, onSearch, onMemory, onCabinet, onDynamics, onNotes, memorySaved, notesNudge, voice }: {
  conversationId?: string;
  ready: boolean;
  searchOpen: boolean;
  onSearch: () => void;
  onMemory: () => void;
  /** «Личный кабинет»: the way into the cabinet from a conversation (owner, 06.12.2026). */
  onCabinet: () => void;
  onDynamics: () => void;
  onNotes: () => void;
  memorySaved: boolean;
  notesNudge: boolean;
  /** The voice of Stacy in this conversation: absent when the account has no voice; locked on the plans that cannot choose (a lock, then the offer). */
  voice?: { locked: boolean; onOpen: () => void };
}) {
  const { theme } = useTheme();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      // The card of the first-visit walk is not «outside»: the walk opens this menu and keeps it open while it explains the rows.
      if (event.target instanceof Element && event.target.closest('[data-first-visit-tour]')) return;
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { setOpen(false); trigger.current?.focus(); }
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);
  const action = (run: () => void) => { setOpen(false); run(); };
  const button = `relative flex h-[32px] w-[32px] shrink-0 items-center justify-center rounded-lg ${theme.surfaceHover} ${theme.textSecondary}`;
  const row = `flex w-full items-center gap-3 rounded-lg px-3 py-3 text-left text-sm ${theme.textSecondary} ${theme.surfaceHover} disabled:opacity-30`;
  return <div className="ml-auto flex shrink-0 items-center gap-[2px] sm:hidden">
    <InterfaceSizePicker compact />
    <button data-usage-id="MobileChatActions.button.1" type="button" className={`${button} ${searchOpen ? 'ring-1 ring-[#c9a96e]/35' : ''}`}
      aria-label={searchOpen ? 'Закрыть поиск' : 'Поиск в диалоге'} onClick={onSearch}>
      <Search className="h-4 w-4" strokeWidth={1.5} />
    </button>
    <EmergencyHelpButton compact />
    <div ref={root} className="relative" onBlur={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
    }}>
      <button data-usage-id="MobileChatActions.button.2" ref={trigger} type="button" className={button} aria-label="Другие действия беседы"
        data-tour="chat-menu dynamics notes voice-choice" data-tour-menu
        aria-expanded={open} aria-controls={panelId} onClick={() => setOpen(value => !value)}>
        <MoreHorizontal className="h-[20px] w-[20px]" strokeWidth={2} />
        {ready && <DynamicsReadyIndicator quiet className={`pointer-events-none absolute -right-[4px] -top-[10px] rounded-sm p-0.5 ${theme.bg}`} />}
      </button>
      {open && <div id={panelId} aria-label="Действия беседы" data-tour-panel className={`absolute right-0 top-full z-30 mt-2 w-[240px] max-w-[calc(100vw-32px)] rounded-xl border p-1 shadow-lg ${theme.bg} ${theme.border}`}>
        <button data-usage-id="MobileChatActions.button.cabinet" type="button" className={row} onClick={() => action(onCabinet)}>
          <User className="h-4 w-4 shrink-0" strokeWidth={1.5} />Личный кабинет
        </button>
        <button data-usage-id="MobileChatActions.button.3" type="button" className={row} onClick={() => action(onMemory)}>
          <Brain className={`h-4 w-4 shrink-0 ${memorySaved ? 'text-[#c9a96e]' : ''}`} strokeWidth={1.5} />Память беседы
        </button>
        <button data-usage-id="MobileChatActions.button.4" type="button" className={row} data-tour="dynamics" disabled={!conversationId} onClick={() => action(onDynamics)}>
          <span className="relative shrink-0">
            <Activity className="h-4 w-4" strokeWidth={1.5} />
            {ready && <DynamicsReadyIndicator quiet className={`pointer-events-none absolute -right-[6px] -top-[12px] rounded-sm p-0.5 ${theme.bg}`} />}
          </span>
          <span className="flex-1">{DYNAMICS_COPY.title}</span>
        </button>
        <button data-usage-id="MobileChatActions.button.5" type="button" className={`${row} ${notesNudge ? 'bg-[#c9a96e]/10' : ''}`} data-tour="notes" disabled={!conversationId} onClick={() => action(onNotes)}>
          <Feather className={`h-4 w-4 shrink-0 ${notesNudge ? 'text-[#c9a96e]' : ''}`} strokeWidth={1.5} />{REFLECTION_COPY.title}
        </button>
        {voice && <button data-usage-id="MobileChatActions.button.6" type="button" className={row} data-tour="voice-choice" disabled={!conversationId} onClick={() => action(voice.onOpen)}>
          <Volume2 className="h-4 w-4 shrink-0" strokeWidth={1.5} />
          <span className="flex-1">{VOICE_CHOICE_COPY.menuItem}</span>
          {voice.locked && <Lock className="h-3.5 w-3.5 shrink-0 opacity-70" strokeWidth={1.5} aria-label="Доступно на премиуме" />}
        </button>}
      </div>}
    </div>
  </div>;
}
