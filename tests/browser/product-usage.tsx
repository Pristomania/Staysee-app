import { StrictMode, useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { AdminContext } from '../../src/admin/adminContext';
import { LegacyUsageSection as UsageSection } from '../../src/admin/sections/UsageSection';
import { ThemeProvider } from '../../src/context/ThemeContext';
import { ConversationGuideContent } from '../../src/components/screens/ConversationGuideScreen';
import { bindUsageSession, clearUsage, flushUsage } from '../../src/lib/productUsage/runtime';
import { moscowToday } from '../../src/lib/productUsage/viewModels';
import { buildUsageReport, type UsageParams } from '../../supabase/functions/_shared/productUsageReport';
import type { AdminCallResult } from '../../src/lib/admin/adminApi';
import '../../src/index.css';
import App from '../../src/App';
import { ConversationAccessGate } from '../../src/components/ConversationAccessGate';
import { ProductUsageScreenView } from '../../src/components/ProductUsageScreenView';
const denyAccess = async () => ({ allowed: false, paidFeatures: false, fullAccess: false });
function CoveredView() {
  const [covered, setCovered] = useState(true);
  return <><button onClick={() => setCovered(false)}>Показать экран</button><div aria-hidden={covered || undefined}><ProductUsageScreenView screen="conversation-notes" /><p>Скрытый экран под блокировкой</p></div></>;
}

const now = Date.parse(moscowToday()), day = new Date(now - 86400_000).toISOString().slice(0, 10);
const base = { day, screen: 'conversation-guide', action: 'guide.copy', outcome: 'click', tier: 'free', device: 'phone', technical: false, version: 'v1', topic: 'tired', example: 'rest', amount: 40, users: { 1: 3, 2: 4, 3: 2, 4: 2, 5: 3, 6: 1 } };
const fixture = { meta: { enabled: true, started_at: new Date(now - 100 * 86400_000).toISOString(), last_received_at: new Date().toISOString() }, rows: [base,
  { ...base, outcome: 'success', amount: 39 }, { ...base, outcome: 'error', amount: 1 },
  { ...base, action: 'guide.conversations', amount: 13 }, { ...base, technical: true, amount: 1000 },
  { ...base, screen: 'main', action: 'screen.view', topic: '', example: '', outcome: 'view', amount: 100 },
  { ...base, topic: 'worries', example: 'sleep', users: { 8: 4 }, amount: 1 },
] };
export function UsageHarness() {
  const [mode, setMode] = useState<'normal' | 'empty' | 'error' | 'guide' | 'app' | 'stale' | 'blocked' | 'covered'>('normal');
  const context = useMemo(() => ({ labels: [], call: async <T,>(_action: string, params: Record<string, unknown>): Promise<AdminCallResult<T>> => {
    await new Promise(r => setTimeout(r, 100));
    if (mode === 'error') return { ok: false, status: 503, reason: 'network' };
    if (mode === 'stale') return { ok: false, status: 401, reason: 'password_stale' };
    return { ok: true, data: buildUsageReport(mode === 'empty' ? { ...fixture, rows: [] } : fixture, params as unknown as UsageParams) as T };
  } }), [mode]);
  useEffect(() => {
    bindUsageSession(null, true);
    const timer = setInterval(flushUsage, 200);
    return () => { clearInterval(timer); clearUsage(); };
  }, []);
  return <><div className="p-3 flex flex-wrap gap-3 border-b">{(['normal', 'empty', 'error', 'guide', 'app', 'stale', 'blocked', 'covered'] as const).map(m => <button key={m} onClick={() => setMode(m)}>{m}</button>)}</div>
    {mode === 'covered' ? <CoveredView /> : mode === 'blocked' ? <ThemeProvider><ConversationAccessGate identityKey="usage-denied-fixture" verified conversationId={null} requirePaid readAccess={denyAccess} onInvalidate={() => {}} onBack={() => setMode('normal')} onPlans={() => setMode('normal')}><ProductUsageScreenView screen="memory" /><p>СЕКРЕТ ВНУТРИ ЗАКРЫТОГО ЭКРАНА</p></ConversationAccessGate></ThemeProvider>
      : mode === 'app' ? <App /> : mode === 'guide' ? <ThemeProvider><ConversationGuideContent onBack={() => setMode('normal')} onConversations={() => { document.title = 'Переход к беседам'; }} /></ThemeProvider>
      : <AdminContext.Provider value={context}><main className="p-4"><UsageSection /></main></AdminContext.Provider>}
  </>;
}
createRoot(document.getElementById('root')!).render(<StrictMode><UsageHarness /></StrictMode>);
