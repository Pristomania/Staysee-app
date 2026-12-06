// The real «Применить баллы» box and the refresh of the price, with made-up data. ?balance=<kopecks> sets the balance of the wallet.
import React, { useMemo } from 'react';
import { createRoot } from 'react-dom/client';
import { ThemeProvider, useTheme } from '../../src/context/ThemeContext';
import { ReferralCheckout, type ReferralApi } from '../../src/components/payments/ReferralBonusChoice';
import { parseReferralQuote } from '../../src/lib/referralParsing';
import '../../src/index.css';

const balance = Number(new URLSearchParams(location.search).get('balance') ?? '0');

function Fixture() {
  const { theme } = useTheme();
  const api = useMemo(() => ({
    wallet: async () => ({ enabled: true, code: null, availableKopecks: balance, pendingKopecks: 0, reservedKopecks: 0, invitationCount: 0, welcomeEligible: false }),
    notices: async () => [], dismissNotice: async () => true, history: async () => [], claim: async () => true,
    quote: async (_cart: unknown, use: boolean) => {
      const gross = 249000;
      const discount = use ? Math.min(balance, gross * 30 / 100) : 0;
      return parseReferralQuote({ id: crypto.randomUUID(), productId: 'basic', addVoice: false, grossKopecks: gross, welcomeDiscountKopecks: 0, bonusDiscountKopecks: discount, payableKopecks: gross - discount, expiresAt: '2099-12-01T00:00:00Z', renewalPriceKopecks: gross });
    },
    renewal: async () => { throw Error('not used'); }, reserveRenewal: async () => true,
  }) as unknown as ReferralApi, []);
  return <main className={`min-h-screen p-4 ${theme.bg} ${theme.textPrimary}`}><div className="mx-auto max-w-xl">
    <ReferralCheckout api={api} productId="basic">{(_quote, _ready, _use, control) => <div>{control}</div>}</ReferralCheckout>
  </div></main>;
}
createRoot(document.getElementById('root')!).render(<ThemeProvider><Fixture /></ThemeProvider>);
