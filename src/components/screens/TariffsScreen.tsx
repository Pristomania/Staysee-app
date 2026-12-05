import { Check, Lock } from 'lucide-react';
import {Fragment,useEffect,useState} from 'react';
import {readCheckoutEntry,clearCheckoutEntryUrl} from '../../lib/checkoutEntry';
import type {BillingProduct} from '../../lib/billingClient';
import {BillingPaymentEntry} from '../payments/BillingPaymentEntry';
import {CurrentTariffTerms} from '../payments/CurrentTariffTerms';
import { useApp } from '../../context/AppContext';
import { usePlan } from '../../context/PlanContext';
import { useTheme } from '../../context/ThemeContext';
import { PAYMENT_AVAILABLE } from '../../lib/payments';
import { counterLine, tariffsRenewalLine } from '../../lib/messageCounter';
import { betaDiscount, BETA_NOTE, PACK_TITLE, PAYMENT_STATUS_LINE, VOICE_PACK_TITLE, packPriceLine, packRows, priceLine, voicePackPriceLine, voicePackRows } from '../../lib/planCopy';
import { planCard, VOLUME_TITLE } from '../../lib/planCards';
import { PLANS } from '../../lib/plans';
import { tariffSectionOrder } from '../../lib/paymentPresentation';
import { ScreenBackHeader, StickyScreenLayout } from '../layout';
import { PaymentTestEntry } from '../payments/PaymentTestEntry';
import { BillingCheckNotice } from '../payments/BillingCheckNotice';
import { VoiceMinutesLine } from '../VoiceMinutesLine';
import { useAuth } from '../../context/AuthContext';

/**
 * The tariffs inside the cabinet: what each plan gives, the person's own counter, and the way to payment. Every closed
 * thing stays on the card, shown as closed, so the person sees what opens with a plan.
 */
export function TariffsScreen() {
  const { navigateBack } = useApp();
  const [product,setProduct]=useState<BillingProduct|null>(()=>readCheckoutEntry(window.location.search));
  useEffect(()=>{if(product)clearCheckoutEntryUrl();},[product]);
  const { user } = useAuth();
  const { theme } = useTheme();
  const { tier, plan: current, counter, loaded, freeRenewable, verificationError, checking, refresh } = usePlan();

  const card = `rounded-xl border ${theme.surface} ${theme.border}`;
  const has = (text: string) => (
    <li key={text} className="flex items-start gap-2.5">
      <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#c9a96e]" strokeWidth={1.8} />
      <span className={`${theme.textSecondary} text-sm font-light`}>{text}</span>
    </li>
  );

  return (
    <StickyScreenLayout
      header={(
        <ScreenBackHeader
          pinned
          onBack={() => product?setProduct(null):navigateBack()}
          title="Тарифы"
          subtitle="Что входит в каждый"
          backLabel="Назад"
        />
      )}
    >
      {(!loaded || verificationError) && <BillingCheckNotice checking={checking} error={verificationError} onRetry={() => void refresh()} />}
      {counter && (
        <div className={`${card} mb-6 px-4 py-3`}>
          <p className={`${theme.textSecondary} text-sm font-light`}>
            {current.label} · {counterLine(counter)}
          </p>
          {tariffsRenewalLine(counter, tier) && (
            <p className={`${theme.textSecondary} mt-1 text-xs font-light`}>{tariffsRenewalLine(counter, tier)}</p>
          )}
          <VoiceMinutesLine userId={user?.id ?? null} className={`${theme.textSecondary} mt-1 text-xs font-light`} />
        </div>
      )}
      <div className="space-y-4 pb-8">
        <BillingPaymentEntry productId={product} onSelectProduct={setProduct} onClose={()=>setProduct(null)}/>
        {!product&&<>
        <PaymentTestEntry />
        {tariffSectionOrder(tier, loaded).map((id) => {
          if(id==='pack100')return <section key={id} data-pack className={`${card} px-5 py-5`}>
            <p className={`${theme.textPrimary} mb-1 text-base font-light`}>{PACK_TITLE}</p>
            <p className={`${theme.textSecondary} mb-4 text-sm font-light`}>{packPriceLine()}</p>
            <ul className="mb-4 space-y-2">{packRows().map(has)}</ul>
            <button data-usage-id="TariffsScreen.button.1" type="button" disabled={!loaded} onClick={()=>{if(loaded)setProduct('pack100');}} className={`w-full rounded-xl border py-3 text-sm font-light transition-all disabled:opacity-50 ${theme.btnBg} ${theme.btnBgHover} ${theme.btnBorder} ${theme.btnText}`}>Перейти к покупке</button>
          </section>;
          if(id==='voice60')return <section key={id} data-pack-voice className={`${card} px-5 py-5`}>
            <p className={`${theme.textPrimary} mb-1 text-base font-light`}>{VOICE_PACK_TITLE}</p>
            <p className={`${theme.textSecondary} mb-4 text-sm font-light`}>{voicePackPriceLine()}</p>
            <ul className="mb-4 space-y-2">{voicePackRows().map(has)}</ul>
            {loaded&&tier==='free'&&<p className={`${theme.textMuted} mb-3 text-xs`}>Доступно на платных тарифах.</p>}
            <button data-usage-id="TariffsScreen.button.2" type="button" disabled={!loaded || tier==='free'} onClick={()=>{if(loaded&&tier!=='free')setProduct('voice60');}} className={`w-full rounded-xl border py-3 text-sm font-light transition-all disabled:opacity-50 ${theme.btnBg} ${theme.btnBgHover} ${theme.btnBorder} ${theme.btnText}`}>Перейти к покупке</button>
          </section>;
          const plan = PLANS[id];
          const isCurrent = loaded && id === tier;
          const deal = betaDiscount(plan);
          const content = planCard(id, { freeRenewable: loaded ? freeRenewable : null });
          return <Fragment key={id}>
            <section
              data-plan={id}
              className={`${card} px-5 py-5 ${isCurrent ? 'border-[#c9a96e]/55' : ''}`}
            >
              <div className="mb-1 flex items-center justify-between gap-3">
                <p className={`${theme.textPrimary} text-base font-light`}>{content.title}</p>
                {isCurrent && <span className="text-[11px] font-light text-[#c9a96e]">Ваш тариф</span>}
              </div>
              {deal && (
                <p data-deal className="mb-2 mt-1 inline-block rounded-full bg-gradient-to-br from-[#e6cd95] to-[#c9a96e] px-3 py-1 text-[11px] font-semibold tracking-wide text-[#16120a] shadow-[0_6px_18px_rgba(201,169,110,0.28)]">
                  {deal.badge}
                </p>
              )}
              {deal ? (
                <div className="mb-4">
                  <p className={`${theme.textSecondary} text-sm font-light`}>
                    <s className="mr-2 opacity-70 decoration-[#c9a96e] decoration-2">{deal.oldPrice}</s>
                    <span className={`${theme.textPrimary} text-lg`}>{priceLine(plan)}</span>
                  </p>
                  <p className={`${theme.textMuted} mt-1 text-xs font-light`}>{deal.after}</p>
                </div>
              ) : (
                <p className={`${theme.textSecondary} mb-4 text-sm font-light`}>{priceLine(plan)}</p>
              )}

              <p className={`${theme.textPrimary} mb-3 text-sm`}>{content.value}</p>

              <ul className="mb-4 space-y-2">{content.features.map(has)}</ul>

              {content.volume.length > 0 && (
                <>
                  <p className={`${theme.textPrimary} mb-2 text-sm font-light`}>{VOLUME_TITLE}</p>
                  <ul className="mb-4 space-y-2">{content.volume.map(has)}</ul>
                </>
              )}

              {content.excluded.length > 0 && (
                <ul data-excluded className="mb-4 space-y-2">
                  {content.excluded.map((text) => (
                    <li key={text} className="flex items-start gap-2.5">
                      <Lock aria-label="Недоступно в этом тарифе" className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${theme.textMuted} opacity-60`} strokeWidth={1.5} />
                      <span className={`${theme.textMuted} text-sm font-light opacity-75`}>{text}</span>
                    </li>
                  ))}
                </ul>
              )}

              {id !== 'free' && !isCurrent && (
                <button data-usage-id="TariffsScreen.button.3" data-usage-variant={id}
                  type="button"
                  disabled={!loaded || tier==='premium'}
                  onClick={()=>{if(loaded&&tier!=='premium')setProduct(id);}}
                  className={`w-full rounded-xl border py-3 text-sm font-light transition-all duration-200 disabled:opacity-50 ${theme.btnBg} ${theme.btnBgHover} ${theme.btnBorder} ${theme.btnBorderHover} ${theme.btnText}`}
                >
                  {content.button}
                </button>
              )}

              {content.footnote && (
                <p data-footnote className={`${theme.textMuted} mt-3 text-xs font-light leading-relaxed`}>{content.footnote}</p>
              )}
            </section>
          </Fragment>;
        })}
        {!PAYMENT_AVAILABLE && (
          <p className={`${theme.textSecondary} text-center text-xs font-light`}>{PAYMENT_STATUS_LINE}</p>
        )}
        </>}
        {/* One link for the whole screen, at the very bottom just above the beta note (owner's wish of 05.12.2026): it belongs to the current tariff, not to one card. */}
        {!product&&<CurrentTariffTerms current={loaded}/>}
        <p data-beta className={`${theme.textSecondary} px-1 text-xs font-light leading-relaxed`}>{BETA_NOTE}</p>
      </div>
    </StickyScreenLayout>
  );
}
