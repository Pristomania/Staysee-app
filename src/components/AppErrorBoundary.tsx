import { Component, type ErrorInfo, type ReactNode } from 'react';
import { reloadPage, reportRenderError } from '../lib/clientErrorReporter';

/**
 * The safety net around the whole app (02.12.2026). Until now a mistake while drawing a screen left the person a white page and nobody
 * knew: React removes the screen it could not draw. Now the person sees a calm page that says their conversations are in place and
 * offers to reload, and the failure is reported (what kind of failure, which screen, which build: never what they wrote).
 *
 * It sits outside the themes, so it uses plain colours that follow the phone's light or dark setting.
 */
export class AppErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    reportRenderError(error, info.componentStack ?? '');
  }

  render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    const dark = typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches;
    return (
      <div
        role="alert"
        style={{
          minHeight: '100vh',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 16,
          padding: '0 24px',
          textAlign: 'center',
          background: dark ? '#17181a' : '#f6f4f0',
          color: dark ? '#e9e7e2' : '#2a2a2a',
          fontFamily: 'system-ui, -apple-system, "Segoe UI", sans-serif',
        }}
      >
        <p style={{ fontSize: 18, fontWeight: 300, margin: 0 }}>Что-то пошло не так.</p>
        <p style={{ fontSize: 14, fontWeight: 300, opacity: 0.8, margin: 0, maxWidth: 320 }}>
          Ваши беседы на месте. Обновите страницу, и всё продолжится. Если это повторяется, напишите в поддержку.
        </p>
        <button data-usage-id="AppErrorBoundary.button.1"
          type="button"
          onClick={() => reloadPage()}
          style={{
            marginTop: 8,
            padding: '12px 28px',
            borderRadius: 12,
            border: `1px solid ${dark ? '#55575c' : '#b9b5ab'}`,
            background: 'transparent',
            color: 'inherit',
            fontSize: 14,
            letterSpacing: '0.1em',
            cursor: 'pointer',
          }}
        >
          Обновить страницу
        </button>
      </div>
    );
  }
}
