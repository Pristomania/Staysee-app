import { Mic, Square } from 'lucide-react';
import {
  formatDictationDuration,
  normalizeVoiceLevel,
  type VoiceDictationPhase,
} from '../../lib/voiceDictationContract';

const BAR_MULTIPLIERS = [0.48, 0.72, 0.9, 0.62, 1, 0.62, 0.9, 0.72, 0.48] as const;
const LOWEST_BAR = 0.15;
/** Quieter than this is shown as silence, louder than LOUDEST as full height (decibels below the maximum). */
const SILENCE_DB = -55;
const LOUDEST_DB = -10;

/**
 * How tall the loudness is shown. By decibels, the way the ear hears: speech into a phone is only 0.01–0.1 of the
 * maximum, and shown as it is the bars did not move at all.
 */
function shownHeight(level: number): number {
  if (level <= 0) return 0;
  return Math.min(1, Math.max(0, (20 * Math.log10(level) - SILENCE_DB) / (LOUDEST_DB - SILENCE_DB)));
}

/**
 * The control strip below the growing composer textarea while recording:
 * mic status, a live waveform, the elapsed time, and Stop. The recognized
 * text itself lives in that textarea, not here -- a 10-minute dictation
 * needs the textarea's own grow-then-scroll room, which this single-line
 * strip was never built to offer.
 */
export function VoiceDictationBar(props: {
  elapsedMs: number;
  level: number;
  phase: VoiceDictationPhase;
  onStop(): void;
  /** Recognised on the server: the words come after «Стоп», and the time is limited. */
  server?: { remainingSeconds: number | null; maxSeconds: number } | null;
  textClass: string;
  mutedClass: string;
}) {
  const { elapsedMs, level, phase, onStop, server = null, textClass, mutedClass } = props;
  const normalizedLevel = normalizeVoiceLevel(level);
  const fallback = normalizedLevel === 0;
  const recognising = server !== null && phase === 'stopping';
  const minutesLeft = server && server.remainingSeconds !== null ? Math.ceil(server.remainingSeconds / 60) : null;

  return (
    <div
      className="flex min-h-11 min-w-0 flex-1 items-center gap-3"
      role="status"
      aria-live="polite"
      aria-label={phase === 'starting' ? 'Голосовой ввод запускается' : recognising ? 'Распознаю запись' : 'Идёт голосовой ввод'}
    >
      {/* Blinks while it records, so that it is seen even when the person is silent. */}
      <span data-voice-mic="mic" className={`flex shrink-0 ${phase === 'listening' ? 'animate-pulse' : ''}`}>
        <Mic className="h-4 w-4 text-[#c9a96e]" strokeWidth={1.6} />
      </span>
      <span className={`shrink-0 text-sm font-light ${textClass}`}>
        {phase === 'starting' ? 'Подготавливаю…' : recognising ? 'Распознаю…' : 'Слушаю…'}
      </span>
      <div
        className={`flex h-6 min-w-0 flex-1 items-center justify-center gap-1 ${fallback ? 'voice-wave-fallback' : ''}`}
        data-voice-wave={fallback ? 'fallback' : 'live'}
        aria-hidden="true"
      >
        {BAR_MULTIPLIERS.map((multiplier, index) => {
          const scale = fallback ? multiplier * 0.5 : Math.max(LOWEST_BAR, shownHeight(normalizedLevel) * multiplier);
          return (
            <span
              key={index}
              data-voice-bar={`bar-${index}`}
              className="h-5 w-0.5 rounded-full bg-[#c9a96e]/70 transition-transform duration-100"
              style={{ transform: `scaleY(${scale})` }}
            />
          );
        })}
      </div>
      <span className={`shrink-0 text-right text-xs tabular-nums ${mutedClass}`}>
        {formatDictationDuration(elapsedMs)}
        {server && ` из ${formatDictationDuration(server.maxSeconds * 1000)}`}
        {minutesLeft !== null && <span className="block text-[10px] opacity-70">осталось {minutesLeft} мин</span>}
      </span>
      <button data-usage-id="VoiceDictationBar.button.1"
        type="button"
        onClick={onStop}
        disabled={recognising}
        aria-label="Остановить голосовой ввод"
        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-[#c9a96e]/25 bg-[#c9a96e]/8 transition-colors hover:bg-[#c9a96e]/14 disabled:opacity-30"
      >
        <Square
          className="h-3.5 w-3.5 text-[#c9a96e]/90"
          strokeWidth={1.5}
          fill="currentColor"
        />
      </button>
    </div>
  );
}
