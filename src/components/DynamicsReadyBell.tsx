import { useEffect, useState } from 'react';
import { BellRing } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { usePlan } from '../context/PlanContext';
import { hasAvailableDynamics } from '../lib/dynamicsAvailability';
import { dynamicsAvailabilityDeps } from '../lib/dynamicsAvailabilityClient';

export function DynamicsReadyBell({ className = '', conversationId, quiet = false }: {
  className?: string; conversationId?: string; quiet?: boolean;
}) {
  const { user } = useAuth();
  const { has, accessRevision } = usePlan();
  const weekly = has('conversationDynamics');
  const monthly = has('monthSummary');
  const key = `${user?.id}:${accessRevision}:${weekly}:${monthly}:${conversationId ?? 'all'}`;
  const [readyKey, setReadyKey] = useState<string | null>(null);
  useEffect(() => {
    if (!user || (!weekly && !monthly)) return;
    let active = true;
    let pending = false;
    const check = async() => {
      if (!active || pending || document.visibilityState === 'hidden') return;
      pending = true;
      try {
        const ready = await hasAvailableDynamics(dynamicsAvailabilityDeps, user.id, weekly, monthly, () => active, conversationId);
        if (active) setReadyKey(ready ? key : null);
      } catch { if (active) setReadyKey(null); }
      finally { pending = false; }
    };
    void check();
    const timer = window.setInterval(() => void check(), 60_000);
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', check);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener('focus', check);
      document.removeEventListener('visibilitychange', check);
    };
  }, [user, weekly, monthly, key, conversationId]);
  if (!weekly || readyKey !== key) return null;
  return <span role="img" aria-label="Можно создать новую динамику" title="Можно создать новую динамику" className={`shrink-0 text-[#c9a96e] ${className}`}>
    <BellRing aria-hidden="true" className={quiet ? 'h-3 w-3' : 'dynamics-bell-ring h-5 w-5'} strokeWidth={1.6} />
  </span>;
}
