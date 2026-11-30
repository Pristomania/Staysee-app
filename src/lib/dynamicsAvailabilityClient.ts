import { conversationClient } from './conversationAccessBrowser';
import { supabase } from './supabase';
import { supabaseMonthSummaryDeps } from './monthSummary';
import type { DynamicsAvailabilityDeps } from './dynamicsAvailability';

export const dynamicsAvailabilityDeps: DynamicsAvailabilityDeps = {
  conversations: async(userId) => (await conversationClient.list(userId))
    .filter(c => c.user_id === userId && c.can_read === true).map(c => c.id),
  weekly: async(conversationId) => {
    const { data, error } = await supabase.from('progress_entries').select('created_at')
      .eq('conversation_id', conversationId).eq('entry_type', 'weekly')
      .order('created_at', { ascending: false }).limit(1).maybeSingle();
    if (error) return false;
    return !data || Date.now() >= Date.parse(data.created_at) + 7 * 86_400_000;
  },
  monthly: async(conversationId, userId) => {
    const status = await supabaseMonthSummaryDeps.ask(conversationId, userId, 'status');
    return status.state === 'available' || status.state === 'failed';
  },
};
