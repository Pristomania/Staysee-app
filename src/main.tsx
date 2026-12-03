import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { UpdateNotice } from './components/UpdateNotice.tsx';
import { isAdminPath } from './lib/admin/adminPath.ts';
import { AppErrorBoundary } from './components/AppErrorBoundary.tsx';
import { startClientErrorReporting } from './lib/clientErrorReporter.ts';
import { captureInstallPrompt } from './lib/homeScreenInstall.ts';
import { resolveSupabasePublicConfig } from './lib/supabaseEnv.ts';
import './index.css';

// Errors of this page are reported to the server (src/lib/clientErrorReporter.ts); started before anything is drawn.
// Whether a person is signed in is told by the kept session of the sign-in service, which is read without waiting.
try {
  startClientErrorReporting(
    () => {
      try {
        return Object.keys(localStorage).some((key) => /^sb-.+-auth-token$/.test(key));
      } catch {
        return false;
      }
    },
    resolveSupabasePublicConfig(),
  );
} catch {
  // The reporting is a help, never a condition for the app to open.
}

// Chrome offers «Добавить на экран» early, before any screen is drawn: it is kept for the button (src/components/HomeScreenInstall.tsx).
captureInstallPrompt();

const root = createRoot(document.getElementById('root')!);

if (isAdminPath(window.location.pathname)) {
  // The admin panel is its own chunk: it is downloaded only here, and the normal app never renders it.
  void import('./admin/AdminApp.tsx').then(({ AdminApp }) => {
    root.render(
      <StrictMode>
        <AppErrorBoundary>
          <AdminApp />
        </AppErrorBoundary>
      </StrictMode>,
    );
  });
} else {
  root.render(
    <StrictMode>
      <AppErrorBoundary>
        <App />
        <UpdateNotice />
      </AppErrorBoundary>
    </StrictMode>,
  );
}
