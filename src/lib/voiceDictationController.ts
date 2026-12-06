import {
  appendDictationToDraft,
  normalizeVoiceLevel,
  type VoiceDictationAdapter,
  type VoiceDictationPrepareProgress,
  type VoiceDictationSnapshot,
  type VoiceDictationSession,
} from './voiceDictationContract';
import { beginOptionalOperation, type BeginUsageOperation } from './productUsage/operations';

interface VoiceDictationClock {
  now(): number;
  setInterval(callback: () => void, ms: number): ReturnType<typeof setInterval>;
  clearInterval(id: ReturnType<typeof setInterval>): void;
}

export interface VoiceDictationController {
  getSnapshot(): VoiceDictationSnapshot;
  subscribe(listener: () => void): () => void;
  start(baseDraft: string): Promise<void>;
  stop(): void;
  /** Throws the session away: nothing it still has to say reaches the screen. */
  cancel(): void;
  clearError(): void;
  dispose(): void;
}

const defaultClock: VoiceDictationClock = {
  now: () => Date.now(),
  setInterval: (callback, ms) => setInterval(callback, ms),
  clearInterval: (id) => clearInterval(id),
};

export function createVoiceDictationController(options: {
  adapter: VoiceDictationAdapter;
  clock?: VoiceDictationClock;
  beginOperation?: BeginUsageOperation;
}): VoiceDictationController {
  const { adapter, clock = defaultClock } = options;
  const listeners = new Set<() => void>();
  let snapshot: VoiceDictationSnapshot = {
    supported: adapter.supported,
    phase: 'idle',
    previewDraft: '',
    finalText: '',
    interimText: '',
    elapsedMs: 0,
    level: 0,
    prepareProgress: null,
    errorCode: null,
  };
  let baseDraft = '';
  let session: VoiceDictationSession | null = null;
  let startPromise: Promise<void> | null = null;
  let startedAt = 0;
  let timer: ReturnType<typeof setInterval> | null = null;
  let sessionToken = 0;
  let stopRequested = false;
  let disposed = false;
  let finishUsage: ReturnType<BeginUsageOperation> = () => undefined;

  const publish = (patch: Partial<VoiceDictationSnapshot>) => {
    snapshot = { ...snapshot, ...patch };
    for (const listener of listeners) listener();
  };

  const clearTimer = () => {
    if (timer === null) return;
    clock.clearInterval(timer);
    timer = null;
  };

  const finish = (token: number) => {
    if (disposed || token !== sessionToken) return;
    finishUsage('success');
    sessionToken += 1;
    clearTimer();
    session = null;
    startPromise = null;
    stopRequested = false;
    publish({ phase: 'idle', level: 0, interimText: '', prepareProgress: null, errorCode: null });
  };

  const fail = (token: number, errorCode: VoiceDictationSnapshot['errorCode']) => {
    if (disposed || token !== sessionToken || errorCode === null) return;
    finishUsage('error');
    sessionToken += 1;
    clearTimer();
    session?.dispose();
    session = null;
    startPromise = null;
    stopRequested = false;
    publish({ phase: 'error', level: 0, interimText: '', prepareProgress: null, errorCode });
  };

  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    start(nextBaseDraft) {
      if (disposed) return Promise.resolve();
      if (
        snapshot.phase === 'starting'
        || snapshot.phase === 'preparing'
        || snapshot.phase === 'listening'
        || snapshot.phase === 'stopping'
      ) {
        return startPromise ?? Promise.resolve();
      }

      baseDraft = nextBaseDraft;
      finishUsage = beginOptionalOperation(options.beginOperation);
      if (!adapter.supported) {
        finishUsage('error');
        publish({
          phase: 'error',
          previewDraft: baseDraft,
          finalText: '',
          interimText: '',
          elapsedMs: 0,
          level: 0,
          errorCode: 'unsupported',
        });
        return Promise.resolve();
      }

      sessionToken += 1;
      const token = sessionToken;
      stopRequested = false;
      publish({
        phase: 'starting',
        previewDraft: baseDraft,
        finalText: '',
        interimText: '',
        elapsedMs: 0,
        level: 0,
        prepareProgress: null,
        errorCode: null,
      });

      startPromise = adapter.start({
        onStart() {
          if (disposed || token !== sessionToken) return;
          // The on-device adapter reaches `listening` from `preparing`;
          // the browser adapter still reaches it from `starting`.
          if (snapshot.phase !== 'starting' && snapshot.phase !== 'preparing') return;
          startedAt = clock.now();
          publish({ phase: 'listening', prepareProgress: null });
          timer = clock.setInterval(() => {
            if (token === sessionToken) publish({ elapsedMs: clock.now() - startedAt });
          }, 250);
        },
        onPrepareProgress(progress: VoiceDictationPrepareProgress | null) {
          if (disposed || token !== sessionToken) return;
          if (snapshot.phase !== 'starting' && snapshot.phase !== 'preparing') return;
          const prev = snapshot.prepareProgress;
          if (
            snapshot.phase === 'preparing'
            && prev !== null
            && progress !== null
            && Math.floor(prev.loadedBytes / 1_000_000) === Math.floor(progress.loadedBytes / 1_000_000)
          ) {
            // Same whole-megabyte count as last time: nothing the person would
            // actually see has changed, so skip the re-render. This caps updates
            // at roughly one per megabyte (~83 over a full download) instead of
            // one per network chunk (~1,300-5,200), without ever dropping a
            // genuine phase transition (preparing->listening still always
            // publishes, since that's a different `phase`, not a `prepareProgress`
            // value) or the final 100% state (the last chunk's megabyte count is
            // guaranteed to differ from the second-to-last, since it's whichever
            // leftover amount completes the total).
            return;
          }
          publish({ phase: 'preparing', prepareProgress: progress });
        },
        onTranscript(event) {
          if (disposed || token !== sessionToken) return;
          publish({
            finalText: event.finalText,
            interimText: event.interimText,
            previewDraft: appendDictationToDraft(baseDraft, `${event.finalText}${event.interimText}`),
          });
        },
        onLevel(level) {
          if (disposed || token !== sessionToken || snapshot.phase !== 'listening') return;
          publish({ level: normalizeVoiceLevel(level) });
        },
        onError(errorCode) {
          fail(token, errorCode);
        },
        onEnd() {
          finish(token);
        },
      }).then((nextSession) => {
        if (disposed || token !== sessionToken) {
          nextSession.dispose();
          return;
        }
        session = nextSession;
        if (stopRequested) session.stop();
      }).catch(() => {
        fail(token, 'recognition-failed');
      });

      return startPromise;
    },
    stop() {
      if (
        disposed
        || (snapshot.phase !== 'starting'
          && snapshot.phase !== 'preparing'
          && snapshot.phase !== 'listening')
      ) {
        return;
      }
      stopRequested = true;
      publish({ phase: 'stopping', level: 0 });
      session?.stop();
    },
    cancel() {
      if (disposed || snapshot.phase === 'idle') return;
      finishUsage('cancelled');
      sessionToken += 1;
      clearTimer();
      session?.dispose();
      session = null;
      startPromise = null;
      stopRequested = false;
      publish({ phase: 'idle', previewDraft: '', finalText: '', interimText: '', level: 0, prepareProgress: null, errorCode: null });
    },
    clearError() {
      if (disposed || snapshot.phase !== 'error') return;
      publish({ phase: 'idle', errorCode: null });
    },
    dispose() {
      if (disposed) return;
      finishUsage('cancelled');
      disposed = true;
      sessionToken += 1;
      clearTimer();
      session?.dispose();
      session = null;
      startPromise = null;
      listeners.clear();
    },
  };
}
