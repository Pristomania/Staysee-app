import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createSpeechPlayer, type PlayerAudioContext } from '../lib/voice/speechPlayer';
import type { VoiceStatus } from '../lib/voice/voiceClient';
import { afterDictation } from '../lib/voice/voiceMinutes';
import { browserVoiceClient } from '../lib/voice/voiceClientDeps';

/**
 * The voice through the server for the signed-in person: whether it may be used now and how much is left, the
 * dictation request, and the player of «Слушать». Nothing here is needed for the dictation on the device.
 */
export function useCloudVoice(userId: string | null, conversationId: string | null) {
  const client = useMemo(() => browserVoiceClient(), []);
  const [status, setStatus] = useState<VoiceStatus | null>(null);
  /** The server could not recognise a recording: the device takes over until the app is opened again. */
  const failedRef = useRef(false);
  const statusRef = useRef<VoiceStatus | null>(null);
  statusRef.current = status;
  const conversationRef = useRef(conversationId);
  conversationRef.current = conversationId;

  const refresh = useCallback(() => {
    if (!userId) {
      setStatus(null);
      return;
    }
    void client.status().then(setStatus);
  }, [client, userId]);
  // Asked again with each conversation: the minutes may have run out meanwhile.
  useEffect(() => refresh(), [refresh, conversationId]);

  const dictationReady = useCallback(
    () => !failedRef.current && statusRef.current?.dictation.available === true && statusRef.current.dictation.maxRecordingSeconds > 0,
    [],
  );
  const dictation = useMemo(() => ({
    useCloud: dictationReady,
    maxSeconds: () => statusRef.current?.dictation.maxRecordingSeconds ?? 300,
    transcribe: async (wav: Uint8Array, signal: AbortSignal) => {
      const result = await client.transcribe(wav, conversationRef.current, signal);
      setStatus((before) => before && result.remainingSeconds !== null
        ? {
          ...before,
          ...(before.minutes ? { minutes: afterDictation(before.minutes, result.remainingSeconds) } : {}),
          dictation: {
            ...before.dictation,
            remainingSeconds: result.remainingSeconds,
            maxRecordingSeconds: Math.min(300, result.remainingSeconds),
            available: result.remainingSeconds > 0,
          },
        }
        : before);
      return result.text;
    },
    onFailure: () => {
      failedRef.current = true;
      refresh();
    },
  }), [client, dictationReady, refresh]);

  const [player] = useState(() => createSpeechPlayer({
    speak: (messageId, signal) => client.speak(messageId, signal),
    createContext: () => new AudioContext() as unknown as PlayerAudioContext,
  }));
  const speech = useSyncExternalStore(player.subscribe, player.getState, player.getState);
  // Leaving the conversation ends the listening.
  useEffect(() => () => player.stop(), [player, conversationId]);
  // After listening the minutes are asked again, a moment later: the server writes them when the sound is over.
  const listening = speech.phase !== 'idle';
  const listened = useRef(false);
  useEffect(() => {
    if (listening) {
      listened.current = true;
      return;
    }
    if (!listened.current) return;
    listened.current = false;
    const timer = setTimeout(refresh, 3000);
    return () => clearTimeout(timer);
  }, [listening, refresh]);

  return {
    dictation,
    /** Whether the next recording goes to the server. */
    dictationOnServer: !failedRef.current && status?.dictation.available === true,
    remainingSeconds: status?.dictation.remainingSeconds ?? null,
    canListen: status?.speech.available === true,
    minutes: status?.minutes ?? null,
    speech,
    toggleListen: player.toggle,
  };
}
