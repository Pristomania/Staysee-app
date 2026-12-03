import { supabase } from './supabase';
import { resolveSupabasePublicConfig } from './supabaseEnv';
import { parseMonthAnswer, type MonthAnswer } from './monthSummaryView';
import { deleteProgressEntry, type ProgressEntry } from './progressDiary';
import type { MonthSummaryDeps } from './monthSummaryDeps';

type Kind = 'month' | 'trial';

/** Where the look back of this conversation stands («status»), or asking for a new one («start»). */
export async function askMonthSummary(conversationId: string, userId: string, action: 'status' | 'start', kind: Kind = 'month'): Promise<MonthAnswer> {
  const { data: { session } } = await supabase.auth.getSession();
  const token = session?.access_token;
  const { url, anonKey } = resolveSupabasePublicConfig();
  if (!token || !url || !anonKey) return { state: 'refused' };
  try {
    const res = await fetch(`${url}/functions/v1/month-summary`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, apikey: anonKey },
      body: JSON.stringify({ conversationId, userId, action, kind }),
    });
    return parseMonthAnswer(res.status, await res.json());
  } catch {
    return { state: 'unavailable' };
  }
}

/** The saved looks back of the conversation, the newest first; null when they could not be read. */
export async function fetchMonthSummaries(userId: string, conversationId: string, kind: Kind = 'month'): Promise<ProgressEntry[] | null> {
  const entries: ProgressEntry[] = [];
  const pageSize = 100;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await supabase
      .from('progress_entries')
      .select('id, user_id, entry_date, entry_type, content, conversation_id, created_at')
      .eq('user_id', userId)
      .eq('conversation_id', conversationId)
      .eq('entry_type', kind === 'trial' ? 'trial' : 'monthly')
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .range(offset, offset + pageSize - 1);
    if (error) {
      console.error('[month-summary] fetch:', error.message);
      return null;
    }
    const page = (data ?? []) as ProgressEntry[];
    entries.push(...page);
    if (page.length < pageSize) return entries;
  }
}

export const supabaseMonthSummaryDeps: MonthSummaryDeps = {
  ask: (conversationId, userId, action) => askMonthSummary(conversationId, userId, action),
  fetch: (userId, conversationId) => fetchMonthSummaries(userId, conversationId),
  remove: deleteProgressEntry,
};

export const supabaseTrialReportDeps: MonthSummaryDeps = {
  ask: (conversationId, userId, action) => askMonthSummary(conversationId, userId, action, 'trial'),
  fetch: (userId, conversationId) => fetchMonthSummaries(userId, conversationId, 'trial'),
  remove: deleteProgressEntry,
};
