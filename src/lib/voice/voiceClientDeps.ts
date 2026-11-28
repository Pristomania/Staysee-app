import { supabase } from '../supabase';
import { resolveSupabasePublicConfig } from '../supabaseEnv';
import { createVoiceClient, type VoiceClient } from './voiceClient';

/** The real address and sign-in of voiceClient; kept apart so the requests can be tested without them. */
export function browserVoiceClient(): VoiceClient {
  const { url, anonKey } = resolveSupabasePublicConfig();
  return createVoiceClient({
    url,
    anonKey,
    getToken: async () => (await supabase.auth.getSession()).data.session?.access_token ?? null,
    fetch: (input, init) => fetch(input, init),
  });
}
