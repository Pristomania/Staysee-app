import { useState } from 'react';
import { Lock, Trash2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { requestRoomDeletion } from '../lib/requestRoomDeletion';
import { rememberRoomDeletedNotice } from '../lib/roomDeletedNotice';
import { downloadAllConversations } from '../lib/conversationDownloadBrowser';
import { ROOM_COPY } from '../lib/roomCopy';
import { supabase } from '../lib/supabase';
import { signInGuardMessage } from '../lib/signInGuard';

interface DeleteRoomSectionProps {
  cardClass: string;
  onDeleted: () => void | Promise<void>;
}

export function DeleteRoomSection({ cardClass, onDeleted }: DeleteRoomSectionProps) {
  const { user } = useAuth();
  const { theme } = useTheme();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [file, setFile] = useState<'none' | 'working' | 'handed' | 'failed'>('none');

  function close() {
    setOpen(false);
    setPassword('');
    setError(null);
    setFile('none');
  }

  async function download() {
    if (!user || file === 'working') return;
    setFile('working');
    try { setFile((await downloadAllConversations(user.id)) ? 'handed' : 'none'); }
    catch { setFile('failed'); }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const email = user?.email?.trim();
    if (!email) {
      setError('Не удалось проверить пароль. Выйдите и войдите снова.');
      return;
    }
    if (!password) {
      setError(ROOM_COPY.deleteRoomPasswordWrong);
      return;
    }

    setBusy(true);
    const { error: authErr } = await supabase.auth.signInWithPassword({ email, password });
    if (authErr) {
      setBusy(false);
      setError(signInGuardMessage(authErr, false) ?? ROOM_COPY.deleteRoomPasswordWrong);
      return;
    }

    const result = await requestRoomDeletion();
    setBusy(false);
    if (!result.ok) {
      setError('Не удалось удалить комнату. Попробуйте позже.');
      return;
    }
    // The database has answered with the day the address opens again. The sign-in screen says it once the person is signed out:
    // without this the deleted person was taken to the first screen with no word about what had happened (acceptance 05.12.2026).
    rememberRoomDeletedNotice(result.purgeAfter);
    await onDeleted();
    close();
  }

  if (!open) {
    return (
      <button data-usage-id="DeleteRoomSection.button.1"
        type="button"
        onClick={() => setOpen(true)}
        className={`
          w-full flex items-center justify-center gap-2 py-3 rounded-xl border border-red-400/20
          ${theme.surface} ${theme.surfaceHover} transition-colors
        `}
        aria-label={ROOM_COPY.deleteRoomAction}
      >
        <Trash2 className="w-4 h-4 text-red-400/70" strokeWidth={1.5} />
        <span className="text-red-400/80 text-xs font-light">{ROOM_COPY.deleteRoomAction}</span>
      </button>
    );
  }

  return (
    <form data-usage-id="DeleteRoomSection.form.2"
      onSubmit={(e) => void handleSubmit(e)}
      className={`rounded-xl border border-red-400/20 ${cardClass} px-4 py-4 space-y-3`}
    >
      <p className={`${theme.textMuted} text-xs font-light leading-relaxed`}>
        {ROOM_COPY.deleteRoomHint}
      </p>

      <button data-usage-id="DeleteRoomSection.button.3"
        type="button"
        onClick={() => void download()}
        disabled={busy || file === 'working'}
        className={`w-full py-2.5 rounded-xl border text-xs font-light ${theme.border} ${theme.textSecondary} disabled:opacity-50`}
      >
        {file === 'working' ? ROOM_COPY.deleteRoomDownloading : ROOM_COPY.deleteRoomDownload}
      </button>
      {(file === 'handed' || file === 'failed') && (
        <p role="status" className={`${theme.textMuted} text-xs font-light leading-relaxed`}>
          {file === 'handed' ? ROOM_COPY.deleteRoomDownloaded : ROOM_COPY.deleteRoomDownloadFailed}
        </p>
      )}

      <div className="relative">
        <Lock
          className={`absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 ${theme.textMuted}`}
          strokeWidth={1.5}
        />
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="current-password"
          placeholder={ROOM_COPY.deleteRoomPasswordPlaceholder}
          className={`
            w-full border rounded-xl py-3 pl-10 pr-4 outline-none font-light text-sm
            ${theme.inputBg} ${theme.inputBorder} ${theme.inputText} ${theme.inputPlaceholder}
          `}
        />
      </div>

      {error && (
        <p className="text-red-400/75 text-xs font-light">{error}</p>
      )}

      <div className="flex gap-2">
        <button data-usage-id="DeleteRoomSection.button.4"
          type="button"
          onClick={close}
          disabled={busy}
          className={`flex-1 py-2.5 rounded-xl border text-xs font-light ${theme.border} ${theme.textMuted} disabled:opacity-50`}
        >
          {ROOM_COPY.deleteRoomCancel}
        </button>
        <button data-usage-id="DeleteRoomSection.button.5"
          type="submit"
          disabled={busy || !password}
          className="flex-1 py-2.5 rounded-xl border border-red-400/30 text-red-400/90 text-xs font-light disabled:opacity-50"
        >
          {busy ? '·  ·  ·' : ROOM_COPY.deleteRoomSubmit}
        </button>
      </div>
    </form>
  );
}
