export interface DynamicsAvailabilityDeps {
  conversations: (userId: string) => Promise<string[]>;
  weekly: (conversationId: string) => Promise<boolean>;
  monthly: (conversationId: string, userId: string) => Promise<boolean>;
}

export async function hasAvailableDynamics(
  deps: DynamicsAvailabilityDeps, userId: string, weekly: boolean, monthly: boolean,
  isCurrent: () => boolean = () => true,
  conversationId?: string,
) {
  if (!weekly && !monthly) return false;
  const ids = await deps.conversations(userId);
  for (const id of ids) {
    if (conversationId && id !== conversationId) continue;
    if (!isCurrent()) return false;
    if (weekly && await deps.weekly(id)) return isCurrent();
    if (!isCurrent()) return false;
    if (monthly && await deps.monthly(id, userId)) return isCurrent();
  }
  return false;
}
