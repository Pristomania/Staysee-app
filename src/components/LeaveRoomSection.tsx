import { useState } from 'react';
import { LogOut } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { ROOM_COPY } from '../lib/roomCopy';

/**
 * «Выйти из комнаты» (04.12.2026): the press asks where to leave. «Only on this device» keeps the room open on the person's other
 * phones and computers; «on every device» closes them all. Before, one press did the second without saying so.
 */
export function LeaveRoomSection({ cardClass }: { cardClass: string }) {
  const { signOut } = useAuth();
  const { theme } = useTheme();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  async function leave(everywhere: boolean) {
    if (busy) return;
    setBusy(true);
    try {
      await (everywhere ? signOut({ scope: 'global' }) : signOut({ scope: 'local' }));
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <button data-usage-id="LeaveRoomSection.button.1"
        type="button"
        onClick={() => setOpen(true)}
        // The accent colour of the theme for the words and the icon (the owner found the row lost among the others, 04.12.2026).
        className={`${cardClass} w-full flex items-center gap-3 px-4 py-3.5 ${theme.surfaceHover} ${theme.btnBorderHover} transition-colors`}
      >
        <LogOut className={`w-4 h-4 ${theme.btnText}`} strokeWidth={1.5} />
        <span className={`${theme.btnText} text-sm font-normal`}>{ROOM_COPY.leaveRoom}</span>
      </button>
    );
  }

  const plain = `w-full rounded-lg border py-2.5 text-sm font-light disabled:opacity-50 ${theme.btnBg} ${theme.btnBorder} ${theme.textSecondary}`;
  return (
    <div className={`${cardClass} px-4 py-4 flex flex-col gap-2`}>
      <p className={`${theme.textSecondary} mb-1 text-sm font-light`}>{ROOM_COPY.leaveRoomWhere}</p>
      <button data-usage-id="LeaveRoomSection.button.2"
        type="button"
        disabled={busy}
        onClick={() => void leave(false)}
        className={`w-full rounded-lg border py-2.5 text-sm font-light disabled:opacity-50 ${theme.btnBg} ${theme.btnBgHover} ${theme.btnBorder} ${theme.btnBorderHover} ${theme.btnText}`}
      >
        {ROOM_COPY.leaveRoomHere}
      </button>
      <button data-usage-id="LeaveRoomSection.button.3" type="button" disabled={busy} onClick={() => void leave(true)} className={plain}>
        {ROOM_COPY.leaveRoomEverywhere}
      </button>
      <button data-usage-id="LeaveRoomSection.button.4" type="button" disabled={busy} autoFocus onClick={() => setOpen(false)} className={plain}>
        {ROOM_COPY.leaveRoomCancel}
      </button>
    </div>
  );
}
