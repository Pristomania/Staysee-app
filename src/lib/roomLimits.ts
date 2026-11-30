import { PLANS, planFor } from './plans';

/**
 * How many conversations a person may have at the same time: the number of their plan (src/lib/plans.ts: one on the
 * free plan, three on Basic, six on Premium), or the number the database gives them by hand
 * (user_usage_tiers.max_conversations_override: the owner's accounts and the technical user). The database enforces the
 * same number (migration 087); this is the convenience that tells the person before they try. Deleting a conversation
 * opens a place for a new one. The app keeps no list of people: the one place is the database.
 */
export function getMaxRooms(tier: unknown, override?: number | null): number {
  const given = Math.floor(Number(override));
  return Number.isFinite(given) && given > 0 ? given : planFor(tier).maxConversations;
}

/** Supabase list limit when loading active conversations: room for the most any plan gives, or the person's own number. */
export function getConversationFetchLimit(maxRooms: number): number {
  return Math.max(planFor('premium').maxConversations + 4, maxRooms + 1);
}

export function canCreateRoom(activeCount: number, maxRooms: number): boolean {
  return activeCount < maxRooms;
}

/** Archived rows remain in the safe list but do not occupy the free replacement slot. */
export function canCreateFromConversationList(rows:{can_read?:boolean}[],maxRooms:number):boolean {
  return rows.every(row=>typeof row.can_read==='boolean')&&canCreateRoom(rows.filter(row=>row.can_read===true).length,maxRooms);
}

const ROOMS_IN_WORDS: Record<number, string> = { 1: 'одна беседа', 3: 'три беседы', 6: 'шесть бесед' };

/**
 * What the person reads when the places are taken: how many they have and how to open one. `maxRooms` is the person's own number
 * (getMaxRooms: the plan's, or the one set by hand); when it is not the plan's, the notice names that number and does not
 * promise a bigger plan to someone who already has more.
 */
export function roomLimitNotice(tier: unknown, maxRooms?: number): string {
  const plan = planFor(tier);
  const open = 'Чтобы начать новую, удалите одну из начатых.';
  if (typeof maxRooms === 'number' && Number.isFinite(maxRooms) && maxRooms > 0 && maxRooms !== plan.maxConversations) {
    return `У вас доступно ${maxRooms} бесед. ${open}`;
  }
  const count = ROOMS_IN_WORDS[plan.maxConversations] ?? `${plan.maxConversations} бесед`;
  if (plan.id === 'free') {
    return `На тарифе «${plan.label}» доступна ${count}. ${open} Больше бесед открывается с платным тарифом.`;
  }
  if (plan.id === 'basic') {
    return `На тарифе «${plan.label}» доступно ${count}. ${open} Шесть бесед открывается с тарифом «${PLANS.premium.label}».`;
  }
  return `На тарифе «${plan.label}» доступно ${count}. ${open}`;
}
