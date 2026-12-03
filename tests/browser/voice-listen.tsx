/**
 * «Слушать» and «Стоп» under an answer, with the real hook, button and player, and the server and the sound played by this page: the server
 * answers the state and the choice, and streams six seconds of sound a little faster than they play; the audio context is a stand-in that
 * says what it was asked. The page presses the buttons itself and writes into <pre id="result"> what happened: ?run=first is the first
 * «Слушать» of a conversation (the question, «Отложить», «Стоп»), ?run=chosen is a conversation whose voice is chosen already.
 * Nothing is sent anywhere.
 */
import { createRoot } from 'react-dom/client';
import { useState } from 'react';

import { ListenButton } from '../../src/components/chat/ListenButton';
import { VoiceFirstListenCard } from '../../src/components/chat/VoiceFirstListenCard';
import { useCloudVoice } from '../../src/hooks/useCloudVoice';
import { DEFAULT_VOICE_ID } from '../../src/lib/voiceCatalog';
import { ThemeProvider, useTheme } from '../../src/context/ThemeContext';
import '../../src/index.css';

const run = new URLSearchParams(location.search).get('run') ?? 'first';
const log: string[] = [];
const t0 = performance.now();
const stamp = (what: string) => log.push(`${Math.round(performance.now() - t0)} ${what}`);

// A person who is signed in: what supabase-js reads from the storage.
const key = `sb-${new URL(import.meta.env.VITE_SUPABASE_URL as string).hostname.split('.')[0]}-auth-token`;
localStorage.setItem(key, JSON.stringify({
  access_token: 'fixture.fixture.fixture', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: 'r',
  user: { id: 'user-1', aud: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' },
}));

// The server.
let chosen = run === 'chosen';
const realFetch = window.fetch.bind(window);
window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input);
  if (!url.includes('/functions/v1/voice')) return realFetch(input, init);
  const action = new URL(url).searchParams.get('action');
  stamp(`server ${action}`);
  if (action === 'status') {
    return new Response(JSON.stringify({
      dictation: { available: true, reason: null, remainingSeconds: 9000, maxRecordingSeconds: 300 },
      speech: { available: true, reason: null },
      voice: { canChoose: true, current: DEFAULT_VOICE_ID, chosen },
      minutes: null,
    }), { status: 200 });
  }
  if (action === 'set_voice') {
    await new Promise((resolve) => setTimeout(resolve, 150));
    chosen = true;
    return new Response(JSON.stringify({ voice: DEFAULT_VOICE_ID, conversationId: 'c' }), { status: 200 });
  }
  if (action === 'speak') {
    const piece = new Uint8Array(48000).map((_, i) => (i % 2 === 0 ? 0x10 : 0x08));
    let sent = 0;
    const signal = init?.signal;
    return new Response(new ReadableStream({
      async start(stream) {
        while (sent < 6 && !signal?.aborted) {
          stream.enqueue(piece);
          sent += 1;
          await new Promise((resolve) => setTimeout(resolve, 400));
        }
        if (signal?.aborted) stamp('server speak aborted');
        try { stream.close(); } catch { /* aborted */ }
      },
    }), { status: 200 });
  }
  return new Response('{}', { status: 400 });
};

// The sound: an audio context that says what it was asked and ends each piece when its time comes.
class FakeAudioContext {
  private began = performance.now();
  readonly destination = {};
  get currentTime() { return (performance.now() - this.began) / 1000; }
  createBuffer(_channels: number, length: number, rate: number) { return { duration: length / rate, copyToChannel() {} }; }
  createBufferSource() {
    const now = () => this.currentTime;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const source = {
      buffer: null as { duration: number } | null,
      onended: null as (() => void) | null,
      connect() {},
      start(at: number) {
        stamp(`sound start at ${at.toFixed(2)}`);
        const ms = Math.max(0, (at + (source.buffer?.duration ?? 0) - now()) * 1000);
        timer = setTimeout(() => source.onended?.(), ms);
      },
      stop() { stamp('sound stop'); if (timer) clearTimeout(timer); },
    };
    return source;
  }
  resume() { return Promise.resolve(); }
  close() { stamp('sound context closed'); return Promise.resolve(); }
}
(window as unknown as { AudioContext: unknown }).AudioContext = FakeAudioContext;

function Page() {
  const { theme } = useTheme();
  const cloudVoice = useCloudVoice('user-1', 'conversation-1');
  const [firstListenFor, setFirstListenFor] = useState<string | null>(null);
  const phase = cloudVoice.speech.messageId === 'answer-1' ? cloudVoice.speech.phase : 'idle';
  // The same two handlers as in ChatScreen: the press under the answer and «Отложить».
  const onPress = () => {
    if (cloudVoice.voiceNeedsChoice && cloudVoice.speech.phase === 'idle') {
      setFirstListenFor('answer-1');
      return;
    }
    cloudVoice.toggleListen('answer-1');
  };
  return (
    <div className={`min-h-screen ${theme.bg} px-4 pt-6`}>
      <p className={`${theme.textSecondary} text-sm font-light`}>Вымышленный ответ для проверки.</p>
      <ListenButton phase={phase} failed={false} onPress={onPress} mutedClass={theme.textMuted} />
      <p id="state" className={`${theme.textMuted} text-xs`}>{`phase=${phase} needsChoice=${cloudVoice.voiceNeedsChoice}`}</p>
      {firstListenFor && cloudVoice.voiceNeedsChoice && (
        <VoiceFirstListenCard
          onChoose={() => setFirstListenFor(null)}
          onLater={() => {
            const messageId = firstListenFor;
            setFirstListenFor(null);
            cloudVoice.toggleListen(messageId);
            void cloudVoice.chooseVoice(DEFAULT_VOICE_ID).catch(() => {});
          }}
          borderClass={theme.border}
          surfaceClass={theme.surface}
          textClass={theme.textSecondary}
          mutedClass={theme.textMuted}
        />
      )}
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<ThemeProvider><Page /></ThemeProvider>);

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const press = (pattern: RegExp) => {
  const button = [...document.querySelectorAll('button')].find((b) => pattern.test(b.textContent ?? ''));
  stamp(`press ${pattern.source}: ${button ? 'found' : 'NOT FOUND'}`);
  button?.click();
};
void (async () => {
  // The state of the conversation has come from the server (the question is asked only once it is known).
  for (let waited = 0; waited < 4000 && !/server status/.test(log.join('|')); waited += 50) await wait(50);
  await wait(200);
  stamp(`state ${document.getElementById('state')?.textContent}`);
  press(/Слушать/);
  await wait(300);
  if (run === 'first') {
    stamp(`state ${document.getElementById('state')?.textContent}; question shown: ${/Каким голосом читать эту беседу/.test(document.body.textContent ?? '')}`);
    press(/Отложить/);
    await wait(1300);
  } else {
    await wait(1300);
  }
  stamp(`state before «Стоп»: ${document.getElementById('state')?.textContent}`);
  press(/^Стоп$/);
  await wait(2500);
  stamp(`state after «Стоп»: ${document.getElementById('state')?.textContent}`);
  const out = document.createElement('pre');
  out.id = 'result';
  out.textContent = JSON.stringify(log);
  document.body.appendChild(out);
})();
