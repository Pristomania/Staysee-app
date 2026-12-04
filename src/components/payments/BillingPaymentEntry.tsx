import {useMemo} from 'react';
import {useAuth} from '../../context/AuthContext';
import {usePlan} from '../../context/PlanContext';
import {useApp} from '../../context/AppContext';
import {billingStorage,browserBillingApi,browserReferralApi,REFERRALS_AVAILABLE,submitBillingCheckout,submitRecoveredBillingCheckout} from '../../lib/billingBrowser';
import {PAYMENT_AVAILABLE} from '../../lib/payments';
import type {BillingProduct} from '../../lib/billingClient';
import {BillingPaymentPanel} from './BillingPaymentPanel';
export function BillingPaymentEntry({productId,onClose,onSelectProduct}:{productId:BillingProduct|null;onClose:()=>void;onSelectProduct:(product:BillingProduct)=>void}){
 const {user}=useAuth(),{tier,loaded,ownerId,refresh,purchasedAccessUntil}=usePlan(),{navigateTo}=useApp();
 const userId=user?.id;
 const api=useMemo(()=>userId?browserBillingApi(userId):null,[userId]);
 const referralApi=useMemo(()=>userId&&REFERRALS_AVAILABLE?browserReferralApi(userId):undefined,[userId]);
 if(!userId||!api)return null;
 return <BillingPaymentPanel userId={userId} api={api} referralApi={referralApi} storage={billingStorage} enabled={PAYMENT_AVAILABLE} productId={productId} currentTier={loaded&&ownerId===userId?tier:null} purchasedAccessUntil={loaded&&ownerId===userId?purchasedAccessUntil:null} onSelectProduct={onSelectProduct} onClose={onClose} onCheckout={(cart,checkout,signal)=>submitBillingCheckout(userId,cart,checkout,signal)} onRecoveryCheckout={(value,signal)=>submitRecoveredBillingCheckout(userId,value,signal)} onConversations={()=>navigateTo('main')} onRefreshPlan={refresh}/>;
}
