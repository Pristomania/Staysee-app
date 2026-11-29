import { useEffect, useRef } from 'react';
import { trackUsage } from '../lib/productUsage/runtime';
/** Only a mounted, visible screen emits a view. A route request alone is not a visit. */
export function ProductUsageScreenView({ screen }: { screen: string }) {
  const marker = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let seen = false;
    let timer: ReturnType<typeof setTimeout>;
    const check = () => {
      clearTimeout(timer);
      if (!marker.current?.parentElement || marker.current.parentElement.closest('[aria-hidden="true"], [inert], [hidden]')) { seen = false; return; }
      if (!seen) timer = setTimeout(() => { seen = true; trackUsage({ screen, action: 'screen.view', outcome: 'view' }); }, 0);
    };
    const observer = new MutationObserver(check);
    observer.observe(document.documentElement, { subtree: true, attributes: true, attributeFilter: ['aria-hidden', 'inert', 'hidden'] });
    check();
    return () => { clearTimeout(timer); observer.disconnect(); };
  }, [screen]);
  return <span hidden ref={marker} aria-hidden="true" />;
}
