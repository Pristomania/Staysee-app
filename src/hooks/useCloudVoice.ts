import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createSpeechPlayer, type PlayerAudioContext } from '../lib/voice/speechPlayer';
import { startUsageOperation } from '../lib/productUsage/runtime';
import { VoiceError, type VoiceStatus } from '../lib/voice/voiceClient';
import { voiceChoiceView, voiceNeedsChoice } from '../lib/voice/voiceChoiceView';
import { afterDictation, voicePaused } from '../lib/voice/voiceMinutes';
import { browserVoiceClient } from '../lib/voice/voiceClientDeps';

/**
 * The voice through the server for the signed-in person: whether it may be used now and how much is left, the
 * dictation request, and the player of «Слушать». Nothing here is needed for the dictation on the device.
 */
export function useCloudVoice(userId: string | null, conversationId: string | null) {
  const client = useMemo(() => browserVoiceClient(), []);
  const [status, setStatus] = useState<VoiceStatus | null>(null);
  /** The conversation the status was asked for: the voice is the conversation's own, so it is not shown under another one. */
  const [statusFor, setStatusFor] = useState<string | null>(null);
  const statusForRef = useRef<string | null>(null);
  statusForRef.current = statusFor;
  const askedRef = useRef(0);
  /** The server could not recognise a recording: the device takes over until the app is opened again. */
  const failedRef = useRef(false);
  const statusRef = useRef<VoiceStatus | null>(null);
  statusRef.current = status;
  const conversationRef = useRef(conversationId);
  conversationRef.current = conversationId;

  const refresh = useCallback(() => {
    if (!userId) {
      askedRef.current += 1;
      setStatus(null);
      setStatusFor(null);
      return;
    }
    const conversation = conversationRef.current;
    const asked = ++askedRef.current;
    void client.status(conversation).then((next) => {
      // An answer to an older question (another conversation, or an earlier try) is not shown.
      if (asked !== askedRef.current) return;
      setStatus(next);
      setStatusFor(conversation);
    });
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
    beginOperation: () => startUsageOperation('voice.listen.operation'),
    speak: (messageId, signal) => client.speak(messageId, signal),
    createContext: () => new AudioContext() as unknown as PlayerAudioContext,
  }));
  const speech = useSyncExternalStore(player.subscribe, player.getState, player.getState);
  // A refusal for the money of the voice means the status is out of date: it is asked again, so that the notice is shown.
  const supportNeeded = speech.supportNeeded === true;
  useEffect(() => { if (supportNeeded) refresh(); }, [supportNeeded, refresh]);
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

  const voice = useMemo(() => voiceChoiceView(statusFor === conversationId ? status : null), [status, statusFor, conversationId]);
  /** Keeps the voice of the conversation on the server and in what is shown; throws a VoiceError when it could not. */
  const chooseVoice = useCallback(async (id: string): Promise<string> => {
    const conversation = conversationRef.current;
    if (!conversation) throw new VoiceError('invalid_request');
    const kept = await client.chooseVoice(conversation, id);
    setStatus((before) => (before && statusForRef.current === conversation
      ? { ...before, voice: { canChoose: true, current: kept, chosen: true } }
      : before));
    return kept;
  }, [client]);

  return {
    dictation,
    /** The voice of this conversation: hidden (no voice for this account), locked (offer to go up) or open to choose (premium). */
    voice,
    /** The first «Слушать» of this conversation: the person is asked which voice to read in. */
    voiceNeedsChoice: voiceNeedsChoice(voice),
    chooseVoice,
    /** Whether the next recording goes to the server. */
    dictationOnServer: !failedRef.current && status?.dictation.available === true,
    remainingSeconds: status?.dictation.remainingSeconds ?? null,
    canListen: status?.speech.available === true,
    minutes: status?.minutes ?? null,
    /** The money of the voice is spent before its minutes: the person writes to support (migration 158). */
    paused: voicePaused(status),
    speech,
    toggleListen: player.toggle,
  };
}
