import { useEffect, useLayoutEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { useApp } from '../context/AppContext';
import { usageControlEvent } from '../lib/productUsage/client';
import { bindUsageSession, clearUsage, flushUsage, trackUsage } from '../lib/productUsage/runtime';

/** Opt-in annotations only. Never reads textContent, value, href, labels, selection or event key. */
export function ProductUsageObserver() {
  const { user, loading } = useAuth();
  const { currentScreen } = useApp();
  useLayoutEffect(() => { bindUsageSession(user?.id ?? null, !loading); return clearUsage; }, [user?.id, loading]);
  useEffect(() => {
    const capture = (event: Event) => {
      if (!(event.target instanceof Element)) return;
      const el = event.target.closest<HTMLElement>('[data-usage-id]');
      if (!el || el.getAttribute('aria-disabled') === 'true' || el.hasAttribute('disabled')) return;
      if (el.closest('[aria-hidden="true"], [inert], [hidden]')) return;
      const screen = el.closest<HTMLElement>('[data-usage-screen]')?.dataset.usageScreen ?? currentScreen;
      const usage = usageControlEvent(screen, el.dataset.usageId ?? '', event.type as 'click' | 'change' | 'submit', el.dataset.usageVariant);
      if (usage) trackUsage(usage);
    };
    for (const kind of ['click', 'submit', 'change']) document.addEventListener(kind, capture, true);
    const timer = setInterval(flushUsage, 3000);
    const flush = () => flushUsage();
    document.addEventListener('visibilitychange', flush);
    return () => {
      clearInterval(timer);
      for (const kind of ['click', 'submit', 'change']) document.removeEventListener(kind, capture, true);
      document.removeEventListener('visibilitychange', flush);
    };
  }, [currentScreen]);
  return null;
}

