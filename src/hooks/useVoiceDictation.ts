import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { browserLocalVoicePlatform, createLocalVoiceDictationAdapter } from '../lib/localVoiceDictation';
import { createCloudDictationAdapter, createHybridDictationAdapter } from '../lib/voice/cloudDictation';
import {
  createVoiceDictationController,
  type VoiceDictationController,
} from '../lib/voiceDictationController';
import { shouldApplyVoiceSnapshot } from '../lib/chatVoiceIntegration';
import { startUsageOperation } from '../lib/productUsage/runtime';
import { createDeferredVoiceDisposer } from '../lib/voiceDictationLifecycle';
import { browserVoiceModelCacheDeps, isVoiceModelCached } from '../lib/voiceModelCache';
import {
  browserVoiceConsentStorage,
  hasVoiceDownloadConsent,
  rememberVoiceDownloadConsent,
} from '../lib/voiceDownloadConsent';

/** The dictation recognised on the server, when the person may use it (useCloudVoice). */
export interface ServerDictation {
  useCloud(): boolean;
  maxSeconds(): number;
  transcribe(wav: Uint8Array, signal: AbortSignal): Promise<string>;
  onFailure(): void;
}

export function useVoiceDictation(options: {
  disabled: boolean;
  draft: string;
  onDraftChange(value: string): void;
  conversationId: string | null;
  server: ServerDictation;
}) {
  const { disabled, draft, onDraftChange, conversationId, server } = options;
  // The adapters are made once; they read the newest server functions through this.
  const serverRef = useRef(server);
  serverRef.current = server;
  /** Whether the session under way (or the last one) is recognised on the server. */
  const [onServer, setOnServer] = useState(false);
  const onServerRef = useRef(false);
  const controllerRef = useRef<VoiceDictationController | null>(null);
  if (!controllerRef.current) {
    controllerRef.current = createVoiceDictationController({
      beginOperation: () => startUsageOperation('voice.dictation.operation'),
      adapter: createHybridDictationAdapter({
        device: createLocalVoiceDictationAdapter(),
        cloud: createCloudDictationAdapter({
          platform: browserLocalVoicePlatform(),
          maxSeconds: () => serverRef.current.maxSeconds(),
          transcribe: (wav, signal) => serverRef.current.transcribe(wav, signal),
          onFailure: () => serverRef.current.onFailure(),
        }),
        useCloud: () => serverRef.current.useCloud(),
      }),
    });
  }
  const controller = controllerRef.current;
  const disposerRef = useRef<ReturnType<typeof createDeferredVoiceDisposer> | null>(null);
  if (!disposerRef.current) {
    disposerRef.current = createDeferredVoiceDisposer({
      dispose: controller.dispose,
      schedule: (callback) => window.setTimeout(callback, 0),
      cancel: (id) => window.clearTimeout(id),
    });
  }
  const disposer = disposerRef.current;
  const snapshot = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
    controller.getSnapshot,
  );
  const previousSnapshotRef = useRef<typeof snapshot | null>(null);

  /**
   * `null` until the Cache Storage probe answers. The consent decision
   * treats `null` as "ask", so a slow probe can only ever cost one
   * redundant question -- never a download nobody agreed to.
   */
  const [packageCached, setPackageCached] = useState<boolean | null>(null);
  const [consentRemembered, setConsentRemembered] = useState(
    () => hasVoiceDownloadConsent(browserVoiceConsentStorage()),
  );

  useEffect(() => {
    let cancelled = false;
    // Probing before the microphone is ever pressed is the whole point:
    // somebody who already has the package must not be asked to agree to a
    // download that is not going to happen. `isVoiceModelCached` swallows
    // its own failures and answers `false`, so this never rejects.
    void isVoiceModelCached(browserVoiceModelCacheDeps()).then((cached) => {
      if (!cancelled) setPackageCached(cached);
    });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (disabled) controller.stop();
  }, [controller, disabled]);

  // Leaving a conversation: a recording for the server is thrown away, or its words would arrive in the next one.
  useEffect(() => () => {
    if (onServerRef.current) controller.cancel();
    else controller.stop();
  }, [controller, conversationId]);
  useEffect(() => {
    disposer.mount();
    return () => disposer.unmount();
  }, [disposer]);

  useEffect(() => {
    const previous = previousSnapshotRef.current;
    previousSnapshotRef.current = snapshot;
    if (shouldApplyVoiceSnapshot({ previous, current: snapshot })) {
      onDraftChange(snapshot.previewDraft);
    }
  }, [onDraftChange, snapshot]);

  const start = useCallback(async () => {
    controller.clearError();
    onServerRef.current = serverRef.current.useCloud();
    setOnServer(onServerRef.current);
    await controller.start(draft);
  }, [controller, draft]);

  const rememberConsent = useCallback(() => {
    rememberVoiceDownloadConsent(browserVoiceConsentStorage());
    setConsentRemembered(true);
  }, []);

  return {
    snapshot,
    onServer,
    start,
    stop: controller.stop,
    clearError: controller.clearError,
    packageCached,
    consentRemembered,
    rememberConsent,
  };
}
