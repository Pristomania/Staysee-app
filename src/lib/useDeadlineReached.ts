import { useEffect, useState } from 'react';

/** Refresh the control at its deadline even when the screen stays open. */
export function useDeadlineReached(iso: string | null | undefined) {
  const [now, setNow] = useState(Date.now);
  const deadline = iso ? Date.parse(iso) : NaN;
  useEffect(() => {
    if (!Number.isFinite(deadline) || now >= deadline) return;
    const remaining = deadline - Date.now();
    const timer = window.setTimeout(() => setNow(Date.now()), Math.max(0, Math.min(remaining, 2_147_483_647)));
    return () => window.clearTimeout(timer);
  }, [deadline, now]);
  return Number.isFinite(deadline) && now >= deadline;
}
