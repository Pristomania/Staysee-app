import type { ProductUsageEvent } from './catalog';
export type OperationOutcome = 'success' | 'error' | 'cancelled';
export type UsageOperationAction = 'chat.copy' | 'voice.dictation.operation' | 'voice.listen.operation';
export type BeginUsageOperation = () => (outcome: OperationOutcome) => void;
export function beginOptionalOperation(begin?: BeginUsageOperation): (outcome: OperationOutcome)=>void {
  try { const finish = begin?.(); return outcome => { try { finish?.(outcome); } catch { /* best effort */ } }; }
  catch { return () => undefined; }
}
export function createUsageOperation(action: UsageOperationAction, record: (event: ProductUsageEvent)=>void): (outcome: OperationOutcome)=>void {
  const emit = (outcome: ProductUsageEvent['outcome']) => { try { record({screen:'chat',action,outcome}); } catch { /* telemetry never changes the operation */ } };
  emit('click');
  let ended = false;
  return outcome => { if (!ended) { ended = true; emit(outcome); } };
}
