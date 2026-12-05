// First of all: reads the state of the history entry before anything can write over it (src/lib/bootScreen.ts).
import './lib/bootScreen.ts';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { UpdateNotice } from './components/UpdateNotice.tsx';
import { isAdminPath } from './lib/admin/adminPath.ts';
import { AppErrorBoundary } from './components/AppErrorBoundary.tsx';
import { reloadPage, reportPageHealth, startClientErrorReporting } from './lib/clientErrorReporter.ts';
import { startResumeGuard } from './lib/resumeGuard.ts';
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

// A page that comes back from being folded (or starts) and shows nothing is pushed to draw, reported and, as the last resort, loaded once more.
try {
  startResumeGuard(reportPageHealth, reloadPage);
} catch {
  // A help, never a condition for the app to open.
}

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
