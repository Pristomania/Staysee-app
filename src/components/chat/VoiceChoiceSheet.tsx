import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Play, Square, X } from 'lucide-react';
import { useTheme } from '../../context/ThemeContext';
import { VOICE_CHOICES } from '../../lib/voiceCatalog';
import { VoiceError } from '../../lib/voice/voiceClient';
import { VOICE_CHOICE_COPY, voiceChoiceFailureText, voiceSampleUrl, type VoiceChoiceView } from '../../lib/voice/voiceChoiceView';
import { LockedFeaturePanel } from '../LockedPanels';

type Note = { kind: 'saving' | 'failed'; text: string } | null;

/**
 * The voice of «Слушать» in ONE conversation (owner, 03.12.2026), opened from the menu of the conversation and from «Выбрать» at the first
 * «Слушать». The premium plan sees the list with a short sample of each voice and chooses by a touch (kept at once); the other plans see the
 * offer with the button «Повысить». The voices have no names: there is one name, «Стейси».
 */
export function VoiceChoiceSheet({ view, onChoose, onClose }: {
  view: Exclude<VoiceChoiceView, { kind: 'hidden' }>;
  /** Keeps the voice for this conversation; gives back the voice the server kept, throws a VoiceError when it could not. */
  onChoose(id: string): Promise<string>;
  /** The list is put away (the cross, Escape, a touch outside): there is no button to confirm, a voice is kept at the touch. */
  onClose(): void;
}) {
  const { theme } = useTheme();
  const [selected, setSelected] = useState<string | null>(view.kind === 'choose' ? view.current : null);
  /** The voice shown ticked is kept for the conversation: a voice not yet chosen is shown ticked as the main one, and closing keeps it. */
  const [kept, setKept] = useState(view.kind === 'choose' && view.chosen);
  const keptRef = useRef(kept);
  keptRef.current = kept;
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  const [note, setNote] = useState<Note>(null);
  const [playing, setPlaying] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  /** The newest request wins: a slow answer to an older choice must not undo a newer one. */
  const requestRef = useRef(0);

  function stopSample() {
    audioRef.current?.pause();
    audioRef.current = null;
    setPlaying(null);
  }

  // What is ticked is what is used: whatever way the list is put away, a voice that was only shown as the main one is kept as it is, so that
  // the question at «Слушать» does not come back (the owner closed the list without touching a voice and was asked again, 03.12.2026).
  const keepTicked = () => {
    if (view.kind === 'choose' && !keptRef.current && selectedRef.current) {
      setKept(true);
      keptRef.current = true;
      void onChoose(selectedRef.current).catch(() => { keptRef.current = false; });
    }
  };
  // The latest «close» without restarting the effect: a new function on each render of the chat must not stop a sample that is playing.
  const closeRef = useRef(() => {});
  closeRef.current = () => { keepTicked(); onClose(); };
  useEffect(() => {
    panelRef.current?.focus();
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') closeRef.current(); };
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('keydown', escape);
      audioRef.current?.pause();
    };
  }, []);

  function toggleSample(id: string) {
    if (playing === id) {
      stopSample();
      return;
    }
    stopSample();
    const audio = new Audio(voiceSampleUrl(id));
    audioRef.current = audio;
    audio.onended = () => { if (audioRef.current === audio) stopSample(); };
    audio.onerror = () => { if (audioRef.current === audio) stopSample(); };
    setPlaying(id);
    void audio.play().catch(() => { if (audioRef.current === audio) stopSample(); });
  }

  async function choose(id: string) {
    if (view.kind !== 'choose' || (id === selected && kept)) return;
    const before = selected;
    const request = ++requestRef.current;
    setSelected(id);
    setNote({ kind: 'saving', text: VOICE_CHOICE_COPY.saving });
    try {
      const keptVoice = await onChoose(id);
      if (request !== requestRef.current) return;
      setSelected(keptVoice);
      setKept(true);
      setNote(null);
    } catch (error) {
      if (request !== requestRef.current) return;
      setSelected(before);
      setNote({ kind: 'failed', text: voiceChoiceFailureText(error instanceof VoiceError ? error.code : null) });
    }
  }

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center"
      // A click, not a touch-down: the click that follows a touch must not fall through onto the chat under the list.
      onClick={(event) => { if (event.target === event.currentTarget) closeRef.current(); }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={VOICE_CHOICE_COPY.title}
        tabIndex={-1}
        className={`max-h-[88vh] w-full max-w-md overflow-y-auto rounded-t-2xl border px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-4 shadow-xl outline-none sm:rounded-2xl ${theme.bg} ${theme.border}`}
      >
        <div className="flex items-start gap-3">
          <p className={`${theme.textPrimary} flex-1 text-sm font-light`}>{VOICE_CHOICE_COPY.title}</p>
          <button data-usage-id="VoiceChoiceSheet.button.1" type="button" onClick={() => closeRef.current()} aria-label={VOICE_CHOICE_COPY.cross} className={`shrink-0 rounded-lg p-1 ${theme.surfaceHover} ${theme.textSecondary}`}>
            <X className="h-4 w-4" strokeWidth={1.5} aria-hidden />
          </button>
        </div>

        {view.kind === 'locked' ? (
          <div
            className="mt-3"
            onClick={(event) => { if (event.target instanceof Element && event.target.closest('button')) closeRef.current(); }}
          >
            <LockedFeaturePanel hint={VOICE_CHOICE_COPY.lockedHint} />
          </div>
        ) : (
          <>
            <p className={`${theme.textMuted} mt-1 text-xs font-light`}>{VOICE_CHOICE_COPY.lead}</p>
            <div role="radiogroup" aria-label={VOICE_CHOICE_COPY.title} className="mt-3 space-y-1.5">
              {VOICE_CHOICES.map((voice) => {
                const active = voice.id === selected;
                const isPlaying = playing === voice.id;
                return (
                  <div
                    key={voice.id}
                    className={`flex items-stretch gap-1 rounded-lg border transition-colors ${active ? 'border-[#c9a96e]/50 bg-[#c9a96e]/[0.08]' : `${theme.border} ${theme.surfaceHover}`}`}
                  >
                    <button data-usage-id="VoiceChoiceSheet.button.2"
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => void choose(voice.id)}
                      className="flex min-w-0 flex-1 items-start gap-3 px-3 py-2.5 text-left"
                    >
                      <span
                        aria-hidden
                        className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded border transition-colors ${active ? 'border-[#c9a96e] bg-[#c9a96e]/20 text-[#c9a96e]' : theme.border}`}
                      >
                        {active && <Check className="h-3.5 w-3.5" strokeWidth={2.5} />}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-baseline gap-2">
                          <span className={`${theme.textPrimary} text-sm font-light`}>{voice.label}</span>
                          {/* The word that tells the touch took: «Выбран» (or «Сохраняю…» for a moment). */}
                          {active && (
                            <span role="status" className="text-xs font-light text-[#c9a96e]">
                              {note?.kind === 'saving' ? VOICE_CHOICE_COPY.saving : VOICE_CHOICE_COPY.chosen}
                            </span>
                          )}
                        </span>
                        <span className={`${theme.textSecondary} mt-0.5 block text-xs font-light leading-relaxed`}>{voice.description}</span>
                      </span>
                    </button>
                    <button data-usage-id="VoiceChoiceSheet.button.3"
                      type="button"
                      onClick={() => toggleSample(voice.id)}
                      aria-pressed={isPlaying}
                      aria-label={`${isPlaying ? VOICE_CHOICE_COPY.stop : VOICE_CHOICE_COPY.listen}: ${voice.label}`}
                      className={`flex shrink-0 items-center gap-1.5 rounded-lg px-3 text-xs font-light ${theme.btnText}`}
                    >
                      {isPlaying ? <Square className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden /> : <Play className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden />}
                      <span>{isPlaying ? VOICE_CHOICE_COPY.stop : VOICE_CHOICE_COPY.listen}</span>
                    </button>
                  </div>
                );
              })}
            </div>
            {note?.kind === 'failed' && (
              <p role="alert" className="mt-2 pl-1 text-xs font-light text-red-400">{note.text}</p>
            )}
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}
