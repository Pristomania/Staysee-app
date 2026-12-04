import { useAuth } from '../../context/AuthContext';
import { useApp } from '../../context/AppContext';
import { REFERRAL_RULES_META, REFERRAL_RULES_SECTIONS } from '../../content/legal/referralRules';
import { LegalDocumentView } from '../legal/LegalDocumentView';
import { ScreenBackHeader, StickyScreenLayout } from '../layout';

export function ReferralRulesScreen() {
  const { user } = useAuth();
  const { navigateBack } = useApp();

  return (
    <StickyScreenLayout
      header={(
        <ScreenBackHeader
          pinned
          onBack={() => navigateBack()}
          title={REFERRAL_RULES_META.title}
          subtitle={REFERRAL_RULES_META.subtitle}
          backLabel={user ? 'Назад' : 'Назад к регистрации'}
        />
      )}
    >
      <LegalDocumentView meta={REFERRAL_RULES_META} sections={REFERRAL_RULES_SECTIONS} />
    </StickyScreenLayout>
  );
}
