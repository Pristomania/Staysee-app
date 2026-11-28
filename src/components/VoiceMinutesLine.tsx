import { useEffect, useMemo, useState } from 'react';
import { browserVoiceClient } from '../lib/voice/voiceClientDeps';
import { voiceMinutesLine, type VoiceMinutes } from '../lib/voice/voiceMinutes';

/**
 * The minutes of voice under the counter of messages in the cabinet. The cabinet shows these two counts only
 * (owner's decision of 29.11.2026). Nothing is shown on a plan without voice or when the server cannot say.
 */
export function VoiceMinutesLine({ userId, className }: { userId: string | null; className: string }) {
  const client = useMemo(() => browserVoiceClient(), []);
  const [asked, setAsked] = useState<{ userId: string; minutes: VoiceMinutes | null } | null>(null);
  useEffect(() => {
    if (!userId) return;
    let alive = true;
    void client.status().then((status) => { if (alive) setAsked({ userId, minutes: status?.minutes ?? null }); });
    return () => { alive = false; };
  }, [client, userId]);
  const line = asked && asked.userId === userId ? voiceMinutesLine(asked.minutes) : null;
  return line ? <p className={className}>{line}</p> : null;
}
