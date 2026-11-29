import type { MonthAnswer } from './monthSummaryView';
import type { ProgressEntry } from './progressDiary';

/** What the «Итоги месяца» screen needs from outside; the browser check gives its own. */
export interface MonthSummaryDeps {
  ask(conversationId: string, userId: string, action: 'status' | 'start'): Promise<MonthAnswer>;
  fetch(userId: string, conversationId: string): Promise<ProgressEntry[] | null>;
  remove(entryId: string): Promise<boolean>;
}
