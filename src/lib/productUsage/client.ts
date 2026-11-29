import { parseUsageEvent, USAGE_VARIANTS, type ProductUsageEvent } from './catalog';
import type { UsageBatch } from '../../../supabase/functions/_shared/productUsage';

interface QueueDeps {
  send(batch: UsageBatch, token: string | null): Promise<void>;
  identity(): Promise<{ owner: string | null; token: string | null }>;
  device(): 'phone' | 'computer'; uuid(): string;
}
export class UsageQueue {
  private owner: string | null = null;
  private generation = 0;
  private queue: ProductUsageEvent[] = [];
  private busy = false;
  constructor(private readonly deps: QueueDeps) {}
  bind(owner: string | null): void {
    if (owner !== this.owner) { this.owner = owner; this.generation++; this.queue = []; }
  }
  clear(): void { this.queue = []; this.generation++; }
  scope(): (event: ProductUsageEvent) => void {
    const generation = this.generation;
    return event => { if (generation === this.generation) this.track(event); };
  }
  track(event: ProductUsageEvent): void {
    const checked = parseUsageEvent(event);
    if (checked && this.queue.length < 60) this.queue.push(checked);
  }
  async flush(): Promise<void> {
    if (this.busy || !this.queue.length) return;
    this.busy = true;
    const generation = this.generation;
    try {
      const identity = await this.deps.identity();
      if (generation !== this.generation || identity.owner !== this.owner) return;
      const events = this.queue.splice(0, 20);
      await this.deps.send({ batch_id: this.deps.uuid(), device: this.deps.device(), events }, identity.token);
    } catch { /* best effort: no retry loop, private payload/error log or persistent buffer */ }
    finally { this.busy = false; }
  }
}
export function usageControlEvent(screen: string, action: string, kind: 'click' | 'submit' | 'change', variant?: string): ProductUsageEvent | null {
  const isForm = action.includes('.form.');
  const isChange = action.includes('.select.') || action.includes('.input.');
  if ((isForm && kind !== 'submit') || (isChange && kind !== 'change') || (!isForm && !isChange && kind !== 'click')) return null;
  if (variant !== undefined) {
    if (!USAGE_VARIANTS[action] || !Object.prototype.hasOwnProperty.call(USAGE_VARIANTS[action], variant)) return null;
    action += `.${variant}`;
  }
  return parseUsageEvent({ screen, action, outcome: 'click' });
}
