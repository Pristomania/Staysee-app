import { useEffect, useRef, useState } from 'react';
import { ChevronDown, MessagesSquare } from 'lucide-react';
import { useTheme } from '../context/ThemeContext';

export type ConvOption = { id: string; title: string };

interface ConversationScopePickerProps {
  options: ConvOption[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  emptyLabel?: string;
  /** Те же классы, что у карточек на экране (Memory и т.д.). */
  cardClass?: string;
  plain?: boolean;
}

export function ConversationScopePicker({
  options,
  selectedId,
  onSelect,
  emptyLabel = 'Нет активных бесед',
  cardClass,
  plain = false,
}: ConversationScopePickerProps) {
  const { theme } = useTheme();
  const [open, setOpen] = useState(false);
  const detailsRef = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (!plain || !detailsRef.current) return;
    const details = detailsRef.current;
    const document = details.ownerDocument;
    const dismissOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !details.contains(event.target)) details.open = false;
    };
    let frame: number | undefined;
    const dismissKeyboard = (event: KeyboardEvent) => {
      if (!details.open) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        details.open = false;
        details.querySelector('summary')?.focus();
      } else if (event.key === 'Tab') {
        // A scrollbar may leave focus on the dock, outside details. Observe
        // the keyboard at document level, then let native Tab move focus first.
        if (frame !== undefined) cancelAnimationFrame(frame);
        frame = requestAnimationFrame(() => {
          if (details.isConnected && !details.contains(document.activeElement)) details.open = false;
        });
      }
    };
    document.addEventListener('pointerdown', dismissOutside, true);
    document.addEventListener('keydown', dismissKeyboard, true);
    return () => {
      document.removeEventListener('pointerdown', dismissOutside, true);
      document.removeEventListener('keydown', dismissKeyboard, true);
      if (frame !== undefined) cancelAnimationFrame(frame);
    };
  }, [plain, options.length]);

  const card =
    cardClass ?? `w-full rounded-xl border ${theme.surface} ${theme.border}`;

  const selected = options.find((c) => c.id === selectedId);
  const selectedTitle = selected?.title?.trim() || 'Без названия';

  if (options.length === 0) {
    return (
      <p className={`${theme.textMuted} text-sm font-light`}>{emptyLabel}</p>
    );
  }

  if (plain) return (
    <details
      ref={detailsRef}
      className={`group rounded-lg border ${theme.border} ${theme.surface}`}
    >
      <summary data-usage-id="ConversationScopePicker.summary.1" className={`flex min-h-11 cursor-pointer list-none items-center gap-2 px-3 py-2 outline-offset-4 [&::-webkit-details-marker]:hidden ${theme.textPrimary}`}>
        <span className={`${theme.textSecondary} text-xs`}>Беседа:</span>
        <span className="min-w-0 flex-1 truncate text-sm">{selectedTitle}</span>
        <ChevronDown aria-hidden="true" className="h-4 w-4 shrink-0 group-open:rotate-180" strokeWidth={1.5} />
      </summary>
      <ul aria-label="Выбрать беседу" className={`max-h-60 overflow-y-auto overscroll-contain border-t p-1 ${theme.border}`}>
        {options.map((option) => (
          <li key={option.id}>
            <button data-usage-id="ConversationScopePicker.button.2" type="button" aria-pressed={option.id === selectedId}
              className={`w-full rounded-md px-3 py-3 text-left text-sm break-words ${theme.surfaceHover} ${theme.textPrimary} ${option.id === selectedId ? 'font-medium underline decoration-current/40 underline-offset-4' : ''}`}
              onClick={(event) => {
                const container = event.currentTarget.closest('details');
                onSelect(option.id);
                if (container) {
                  container.open = false;
                  container.querySelector('summary')?.focus();
                }
              }}>
              {option.title?.trim() || 'Без названия'}
            </button>
          </li>
        ))}
      </ul>
    </details>
  );

  return (
    <div className="relative">
      <button data-usage-id="ConversationScopePicker.button.1"
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={`${card} flex items-center gap-3 px-4 py-3 text-left ${theme.surfaceHover} transition-colors`}
        aria-expanded={open}
        aria-haspopup="listbox"
      >
        <MessagesSquare
          className={`w-4 h-4 shrink-0 ${theme.textSecondary} opacity-75`}
          strokeWidth={1.5}
        />
        <div className="flex-1 min-w-0">
          <p className={`${theme.textMuted} text-[11px] font-light tracking-wide opacity-90`}>
            Выбери беседу
          </p>
          <p className={`${theme.textPrimary} text-sm font-light truncate mt-0.5`}>
            {selectedTitle}
          </p>
        </div>
        <ChevronDown
          className={`w-4 h-4 ${theme.textMuted} shrink-0 transition-transform duration-300 ${open ? 'rotate-180' : ''}`}
          strokeWidth={1.5}
        />
      </button>

      {open && (
        <ul
          className="mt-1.5 space-y-1 max-h-48 overflow-y-auto scrollbar-hide"
          role="listbox"
        >
          {options.map((c) => {
            const isActive = c.id === selectedId;
            return (
              <li key={c.id}>
                <button data-usage-id="ConversationScopePicker.button.2"
                  type="button"
                  role="option"
                  aria-selected={isActive}
                  onClick={() => {
                    onSelect(c.id);
                    setOpen(false);
                  }}
                  className={`
                    ${card} w-full text-left px-4 py-2.5 text-sm font-light transition-all duration-200
                    ${theme.surfaceHover}
                    ${isActive ? 'ring-1 ring-[#c9a96e]/25 border-[#c9a96e]/20' : ''}
                  `}
                >
                  <span className={isActive ? 'text-[#c9a96e]' : theme.textSecondary}>
                    {c.title?.trim() || 'Без названия'}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
