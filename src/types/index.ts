export interface Profile {
  id: string;
  email?: string | null;
  plan?: string | null;
  onboarding_completed?: boolean;
  primary_concern?: string;
  /** When false, user_memory is not used in chat or auto-filled from summaries. */
  cross_memory_enabled?: boolean;
  /** Internal comparison mode for the retired pre-V3 memory system. */
  legacy_memory_compat_enabled?: boolean;
  room_deletion_requested_at?: string | null;
  room_purge_after?: string | null;
  created_at: string;
  updated_at?: string;
}

export interface Conversation {
  /** Only safe-list RPC is authoritative; never infer access from list position. */
  can_read?: boolean;
  id: string;
  user_id: string;
  title: string;
  is_active: boolean;
  /** Effective cross-conversation memory setting for this chat. */
  cross_memory_enabled?: boolean;
  created_at: string;
  last_message_at: string;
}

export interface Message {
  id: string;
  conversation_id: string;
  sender: 'user' | 'ai';
  content: string;
  created_at: string;
  /** Client turn UUID — shared by user/ai pair for one submit. */
  client_message_id?: string;
}

export interface UserMemory {
  id: string;
  user_id: string;
  memory_type:
    | 'preference'
    | 'insight'
    | 'theme'
    | 'emotion'
    | 'communication'
    | 'life_context';
  content: string;
  created_at: string;
}

export type Screen =
  | 'welcome'
  | 'greeting'
  | 'login'
  | 'reset-password'
  | 'register'
  | 'main'
  | 'chat'
  | 'profile'
  | 'conversation-guide'
  | 'memory'
  | 'conversation-dynamics'
  | 'conversation-notes'
  | 'tariffs'
  | 'privacy'
  | 'disclaimer'
  | 'referral-rules'
  | 'terms'
  | 'policy'
  | 'consent';
