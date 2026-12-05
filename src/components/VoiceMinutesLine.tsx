import { useEffect, useMemo, useState } from 'react';
import { browserVoiceClient } from '../lib/voice/voiceClientDeps';
import { voiceMinutesLines, type VoiceMinutes } from '../lib/voice/voiceMinutes';

/**
 * The minutes of voice under the counter of messages, a line each (the bought minutes apart). The cabinet shows these two counts only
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
  const lines = asked && asked.userId === userId ? voiceMinutesLines(asked.minutes) : [];
  return <>{lines.map((line) => <p key={line} className={className}>{line}</p>)}</>;
}
