import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Play, Square, Volume2 } from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import { VOICE_CHOICES } from '../lib/voiceCatalog';
import { browserVoiceClient } from '../lib/voice/voiceClientDeps';
import { VoiceError, type VoiceStatus } from '../lib/voice/voiceClient';
import { VOICE_CHOICE_COPY, voiceChoiceFailureText, voiceChoiceView, voiceSampleUrl } from '../lib/voice/voiceChoiceView';
import { LockedFeaturePanel } from './LockedPanels';

type Note = { kind: 'saving' | 'saved' | 'failed'; text: string } | null;

/**
 * The voice of «Слушать» in the cabinet (owner, 03.12.2026). The premium plan chooses among a few voices, each with a short sample; the
 * other plans see an offer to go up with the button «Повысить»; an account without the voice sees nothing. The voices have no names:
 * there is one name, «Стейси».
 */
export function VoiceChoicePanel({ userId }: { userId: string | null }) {
  const { theme } = useTheme();
  const client = useMemo(() => browserVoiceClient(), []);
  const [asked, setAsked] = useState<{ userId: string; status: VoiceStatus | null } | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [note, setNote] = useState<Note>(null);
  const [playing, setPlaying] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  /** The newest request wins: a slow answer to an older choice must not undo a newer one. */
  const requestRef = useRef(0);

  useEffect(() => {
    if (!userId) return;
    let alive = true;
    void client.status().then((status) => { if (alive) setAsked({ userId, status }); });
    return () => { alive = false; };
  }, [client, userId]);

  const stopSample = useCallback(() => {
    audioRef.current?.pause();
    audioRef.current = null;
    setPlaying(null);
  }, []);
  useEffect(() => () => { audioRef.current?.pause(); }, []);

  const view = voiceChoiceView(asked && asked.userId === userId ? asked.status : null);
  const current = selected ?? (view.kind === 'choose' ? view.current : null);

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
    if (view.kind !== 'choose' || id === current) return;
    const before = current;
    const request = ++requestRef.current;
    setSelected(id);
    setNote({ kind: 'saving', text: VOICE_CHOICE_COPY.saving });
    try {
      const kept = await client.chooseVoice(id);
      if (request !== requestRef.current) return;
      setSelected(kept);
      setNote({ kind: 'saved', text: VOICE_CHOICE_COPY.saved });
    } catch (error) {
      if (request !== requestRef.current) return;
      setSelected(before);
      setNote({ kind: 'failed', text: voiceChoiceFailureText(error instanceof VoiceError ? error.code : null) });
    }
  }

  if (view.kind === 'hidden') return null;
  if (view.kind === 'locked') {
    return (
      <div className="mb-6">
        <LockedFeaturePanel title={VOICE_CHOICE_COPY.title} hint={VOICE_CHOICE_COPY.lockedHint} />
      </div>
    );
  }

  return (
    <section className={`mb-6 rounded-xl border px-4 py-3 ${theme.surface} ${theme.border}`} aria-label={VOICE_CHOICE_COPY.title}>
      <div className="flex items-center gap-3">
        <Volume2 className={`h-4 w-4 shrink-0 ${theme.textSecondary} opacity-75`} strokeWidth={1.5} aria-hidden />
        <p className={`${theme.textPrimary} text-sm font-light`}>{VOICE_CHOICE_COPY.title}</p>
      </div>
      <p className={`${theme.textMuted} mt-1 pl-7 text-xs font-light`}>{VOICE_CHOICE_COPY.lead}</p>
      <div role="radiogroup" aria-label={VOICE_CHOICE_COPY.title} className="mt-3 space-y-1.5">
        {VOICE_CHOICES.map((voice) => {
          const active = voice.id === current;
          const isPlaying = playing === voice.id;
          return (
            <div
              key={voice.id}
              className={`flex items-stretch gap-1 rounded-lg border transition-colors ${active ? 'border-[#c9a96e]/50 bg-[#c9a96e]/[0.08]' : `${theme.border} ${theme.surfaceHover}`}`}
            >
              <button
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => void choose(voice.id)}
                className="min-w-0 flex-1 px-3 py-2.5 text-left"
              >
                <span className={`${theme.textPrimary} block text-sm font-light`}>{voice.label}</span>
                <span className={`${theme.textSecondary} mt-0.5 block text-xs font-light leading-relaxed`}>{voice.description}</span>
              </button>
              <button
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
      <p role="status" aria-live="polite" className={`mt-2 min-h-[1rem] pl-1 text-xs font-light ${note?.kind === 'failed' ? 'text-red-400' : theme.textMuted}`}>
        {note?.text ?? ''}
      </p>
    </section>
  );
}
