import { BellRing } from 'lucide-react';
import { useDynamicsReady } from '../hooks/useDynamicsReady';

export function DynamicsReadyBell({ className = '', conversationId, quiet = false }: {
  className?: string; conversationId?: string; quiet?: boolean;
}) {
  const ready = useDynamicsReady(conversationId);
  return ready ? <DynamicsReadyIndicator className={className} quiet={quiet} /> : null;
}

export function DynamicsReadyIndicator({ className = '', quiet = false }: { className?: string; quiet?: boolean }) {
  return <span role="img" aria-label="Можно создать новую динамику" title="Можно создать новую динамику" className={`shrink-0 text-[#c9a96e] ${className}`}>
    <BellRing aria-hidden="true" className={quiet ? 'h-3 w-3' : 'dynamics-bell-ring h-5 w-5'} strokeWidth={1.6} />
  </span>;
}
