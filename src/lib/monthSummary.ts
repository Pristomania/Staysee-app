import { supabase } from './supabase';
import { resolveSupabasePublicConfig } from './supabaseEnv';
import { parseMonthAnswer, type MonthAnswer } from './monthSummaryView';
import { deleteProgressEntry, type ProgressEntry } from './progressDiary';
import type { MonthSummaryDeps } from './monthSummaryDeps';

/** Where the month summary of this conversation stands («status»), or asking for a new one («start»). */
export async function askMonthSummary(conversationId: string, userId: string, action: 'status' | 'start'): Promise<MonthAnswer> {
  const { data: { session } } = await supabase.auth.getSession();
  const token = session?.access_token;
  const { url, anonKey } = resolveSupabasePublicConfig();
  if (!token || !url || !anonKey) return { state: 'refused' };
  try {
    const res = await fetch(`${url}/functions/v1/month-summary`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, apikey: anonKey },
      body: JSON.stringify({ conversationId, userId, action }),
    });
    return parseMonthAnswer(res.status, await res.json());
  } catch {
    return { state: 'refused' };
  }
}

/** The saved summaries of the conversation, the newest first; null when they could not be read. */
export async function fetchMonthSummaries(userId: string, conversationId: string): Promise<ProgressEntry[] | null> {
  const { data, error } = await supabase
    .from('progress_entries')
    .select('id, user_id, entry_date, entry_type, content, conversation_id, created_at')
    .eq('user_id', userId)
    .eq('conversation_id', conversationId)
    .eq('entry_type', 'monthly')
    .order('created_at', { ascending: false })
    .limit(24);
  if (error) {
    console.error('[month-summary] fetch:', error.message);
    return null;
  }
  return (data ?? []) as ProgressEntry[];
}

export const supabaseMonthSummaryDeps: MonthSummaryDeps = { ask: askMonthSummary, fetch: fetchMonthSummaries, remove: deleteProgressEntry };
