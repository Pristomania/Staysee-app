import { useEffect, useRef, useState } from 'react';
import { DynamicsReadyBell } from '../DynamicsReadyBell';
import { useAuth } from '../../context/AuthContext';
import { useApp } from '../../context/AppContext';
import { useTheme } from '../../context/ThemeContext';
import {
  Activity,
  Brain,
  Feather,
  FileText,
  Gauge,
  MessageCircle,
  ScrollText,
  Shield,
} from 'lucide-react';
import { ThemePicker } from '../ThemePicker';
import { usePlan } from '../../context/PlanContext';
import { counterLine, renewalLine } from '../../lib/messageCounter';
import { VoiceMinutesLine } from '../VoiceMinutesLine';
import { BillingCheckNotice } from '../payments/BillingCheckNotice';
import { ROOM_COPY } from '../../lib/roomCopy';
import { documentsOpenOnReturn, setDocumentsOpenOnReturn } from '../../lib/cabinetDocuments';
import { DeleteAccountDataSection } from '../DeleteAccountDataSection';
import { DeleteRoomSection } from '../DeleteRoomSection';
import { AppLockSection } from '../appLock/AppLockSection';
import { CabinetRow } from '../CabinetRow';
import { HomeScreenInstall } from '../HomeScreenInstall';
import { AndroidAppDownload } from '../AndroidAppDownload';
import { LeaveRoomSection } from '../LeaveRoomSection';
import { EmailMarketingPreferences } from '../marketing/EmailMarketingPreferences';
import { ScreenBackHeader, StickyScreenLayout } from '../layout';

export function ProfileScreen() {
  const { signOut, user } = useAuth();
  const {
    navigateTo,
    navigateBack,
    replaceNavigation,
    setConversations,
    setMessages,
    setCurrentConversation,
  } = useApp();
  const { theme } = useTheme();
  const { tier, plan: currentPlan, counter, loaded: planLoaded, checking, verificationError, refresh: refreshBilling } = usePlan();
  const [legalOpen, setLegalOpen] = useState(() => documentsOpenOnReturn());
  // The list stays open on the way back from a document; leaving for anything else forgets it.
  const keepDocuments = useRef(false);
  useEffect(() => () => { setDocumentsOpenOnReturn(keepDocuments.current); }, []);

  const card = `rounded-xl border ${theme.surface} ${theme.border}`;

  async function handleRoomDeleted() {
    setConversations([]);
    setMessages([]);
    setCurrentConversation(null);
    await signOut();
    replaceNavigation('welcome');
  }

  return (
    <StickyScreenLayout
      header={(
        <ScreenBackHeader
          pinned
          onBack={() => navigateBack()}
          title={ROOM_COPY.contextTitle}
          subtitle={ROOM_COPY.contextSubtitle}
          backLabel="К беседам"
        />
      )}
    >
      {user?.email && (
        <p className={`${theme.textMuted} mb-4 text-xs font-light leading-relaxed`}>
          {ROOM_COPY.signedInAs} <span className={`${theme.textSecondary} break-all`}>{user.email}</span>
        </p>
      )}
      {(!planLoaded || verificationError) && <BillingCheckNotice checking={checking} error={verificationError} onRetry={() => void refreshBilling()} />}
      {counter && (
        <div className={`${card} px-4 py-3 mb-6`}>
          <div className="flex items-center gap-3">
            <Gauge className={`w-4 h-4 shrink-0 ${theme.textSecondary} opacity-75`} strokeWidth={1.5} />
            <p className={`flex-1 ${theme.textSecondary} text-sm font-light`}>
              {currentPlan.label} · {counterLine(counter)}
            </p>
            <button data-usage-id="ProfileScreen.button.2"
              type="button"
              onClick={() => navigateTo('tariffs')}
              className={`shrink-0 text-xs font-light underline decoration-dotted underline-offset-4 ${theme.btnText}`}
            >
              Тарифы
            </button>
          </div>
          {renewalLine(counter, tier) && (
            <p className={`${theme.textMuted} mt-1.5 pl-7 text-xs font-light opacity-85`}>{renewalLine(counter, tier)}</p>
          )}
          <VoiceMinutesLine userId={user?.id ?? null} className={`${theme.textMuted} mt-1.5 pl-7 text-xs font-light opacity-85`} />
        </div>
      )}

      <section className="mb-6 space-y-1.5" aria-label="Разделы и настройки" data-tour="cabinet-sections">
          <CabinetRow
            icon={Activity}
            title="Динамика бесед"
            indicator={<DynamicsReadyBell className={`absolute -left-1.5 -top-2.5 p-0.5 ${theme.bg}`} />}
            theme={theme}
            cardClass={card}
            onClick={() => {
              navigateTo('conversation-dynamics', { dynamicsReturnScreen: 'profile' });
            }}
          />
          <CabinetRow
            icon={Feather}
            title="Записки"
            theme={theme}
            cardClass={card}
            onClick={() => {
              navigateTo('conversation-notes', { notesReturnScreen: 'profile' });
            }}
          />
          <CabinetRow
            icon={Brain}
            title="Память бесед"
            theme={theme}
            cardClass={card}
            onClick={() => {
              navigateTo('memory', { memoryReturnScreen: 'profile' });
            }}
          />
        <CabinetRow
          icon={MessageCircle}
          title="Как начать беседу"
          theme={theme}
          cardClass={card}
          onClick={() => navigateTo('conversation-guide')}
        />
        <div>
        <CabinetRow
          icon={ScrollText}
          title="Документы"
          theme={theme}
          cardClass={card}
          trailing="expand"
          onClick={() => setLegalOpen((v) => !v)}
          expanded={legalOpen}
        />
        {legalOpen && (
          <div className="ml-3 mt-1.5 space-y-1 sm:ml-4">
            {[
              { title: 'Правила реферальной программы', screen: 'referral-rules' as const, icon: FileText },
              { title: 'Публичная оферта', screen: 'terms' as const, icon: FileText },
              { title: 'Конфиденциальность', screen: 'privacy' as const, icon: Shield },
              { title: 'Политика обработки данных', screen: 'policy' as const, icon: FileText },
              { title: 'Согласие на обработку данных', screen: 'consent' as const, icon: FileText },
              { title: 'Дисклеймер', screen: 'disclaimer' as const, icon: FileText },
            ].map(({ title, screen, icon }) => (
              <CabinetRow
                key={title}
                icon={icon}
                title={title}
                theme={theme}
                cardClass={card}
                onClick={() => {
                  keepDocuments.current = true;
                  navigateTo(screen, { legalReturnScreen: 'profile' });
                }}
              />
            ))}
          </div>
        )}
        </div>

      {user && <EmailMarketingPreferences userId={user.id} cardClass={card} />}

      {user && (
        <div>
          <AppLockSection
            userId={user.id}
            cardClass={card}
            onPassword={async () => {
              await signOut({ resetAppCode: true });
              replaceNavigation('login');
            }}
          />
        </div>
      )}

      <HomeScreenInstall variant="card" cardClass={card} />
      <AndroidAppDownload variant="card" cardClass={card} />
      </section>

      <section className="space-y-1.5" aria-label="Управление комнатой">
      <LeaveRoomSection cardClass={card} />

      <ThemePicker />

      {/* Two different things: the data of the account (free plan only, the account stays) and the room itself. */}
      {planLoaded && tier === 'free' && (
        <div>
          <DeleteAccountDataSection />
        </div>
      )}
      <DeleteRoomSection cardClass={card} onDeleted={handleRoomDeleted} />
      </section>

      <p className={`mt-6 ${theme.textMuted} text-[11px] font-light leading-relaxed opacity-50 text-center`}>
        Беседы принадлежат вам. Мы не читаем их в штатном режиме.
      </p>
    </StickyScreenLayout>
  );
}
