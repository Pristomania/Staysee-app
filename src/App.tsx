import { useEffect, useState } from 'react';
import { ProductUsageObserver } from './components/ProductUsageObserver';
import { AuthProvider, useAuth } from './context/AuthContext';
import { AppProvider, useApp } from './context/AppContext';
import { ThemeProvider, useTheme } from './context/ThemeContext';
import { PlanProvider, usePlan } from './context/PlanContext';
import { PaywallProvider } from './context/PaywallContext';
import { AppLockGate } from './components/appLock/AppLockGate';
import { PaymentTestReturnRouter } from './components/payments/PaymentTestReturnRouter';
import { BillingReturnRouter } from './components/payments/BillingReturnRouter';
import {ProtectedConversationScreen} from './components/ProtectedConversationScreen';
import {ConversationLeaseProvider} from './context/ConversationLeaseContext';
import { FirstVisitTour } from './components/FirstVisitTour';
import { AndroidUpdateNotice } from './components/AndroidUpdateNotice';
import { canWriteAppHistory, isAppHistoryState, replaceAppHistory } from './lib/appHistory';
import { takeBootScreen } from './lib/bootScreen';
import { hasAuthCallbackNotice } from './lib/authCallbackNotice';
import { markAppReady, reloadPage, setReportRoute } from './lib/clientErrorReporter';
import { hasRoomDeletedNotice } from './lib/roomDeletedNotice';
import {readCheckoutEntry,checkoutEntryDecision,clearCheckoutEntryUrl} from './lib/checkoutEntry';
import {captureReferralInvitation,forgetReferralInvitation} from './lib/referralViewModel';
import {forgetSignupSentNotice} from './lib/signupSentNotice';
import {
  WelcomeScreen,
  LoginScreen,
  ResetPasswordScreen,
  RegisterScreen,
  MainScreen,
  ChatScreen,
  ProfileScreen,
  ConversationGuideScreen,
  MemoryScreen,
  ConversationDynamicsScreen,
  ConversationNotesScreen,
  PrivacyScreen,
  DisclaimerScreen,
  TermsScreen,
  ReferralRulesScreen,
  PrivacyPolicyScreen,
  ConsentScreen,
  TariffsScreen,
} from './components/screens/usageScreens';

const LOADING_RESET_MS = 8000;

const PUBLIC_SCREENS = ['welcome', 'login', 'register', 'terms', 'privacy', 'policy', 'consent', 'disclaimer', 'referral-rules'] as const;
const AUTH_ENTRY_SCREENS = ['welcome', 'login', 'register'] as const;

function AppContent() {
  // The link's code is kept in the browser itself for 7 days: the person may close the tab, and the registration (or the letter) can come later.
  useEffect(()=>{try{captureReferralInvitation(window.location.search,window.localStorage);}catch{/* Restricted storage must never prevent the app from opening. */}},[]);
  const { has: planHas, loaded: planLoaded } = usePlan();
  const { user, loading, passwordRecoveryPending, emergencyResetAuth } = useAuth();
  // Somebody is signed in on this browser: the card «Проверьте почту» is over, and a link's code is of no use to a person who already has an
  // account (it must not wait for the next person on a shared computer).
  useEffect(()=>{if(!user)return;forgetSignupSentNotice();try{forgetReferralInvitation(window.localStorage);}catch{/* Restricted storage must never prevent the app from opening. */}},[user]);
  const {
    currentScreen,
    currentConversation,
    navigateBack,
    replaceNavigation,
    applyHistoryState,
    popNavigationRef,
    seedHistory,
  } = useApp();
  const { theme } = useTheme();
  const [showLoadingReset, setShowLoadingReset] = useState(false);
  const [historySettlement, setHistorySettlement] = useState(0);
  const [checkoutEntry,setCheckoutEntry]=useState(()=>readCheckoutEntry(window.location.search));

  useEffect(() => {
    if (!loading) {
      setShowLoadingReset(false);
      return;
    }
    const timer = window.setTimeout(() => setShowLoadingReset(true), LOADING_RESET_MS);
    return () => window.clearTimeout(timer);
  }, [loading]);

  useEffect(() => {
    if (!loading) seedHistory();
  }, [loading, seedHistory]);

  // For the error reports: the first screen is shown once the app knows whether the person is signed in, and each report says which screen.
  useEffect(() => {
    if (!loading) markAppReady();
  }, [loading]);
  useEffect(() => {
    setReportRoute(String(currentScreen));
  }, [currentScreen]);

  useEffect(() => {
    const onPopState = (event: PopStateEvent) => {
      popNavigationRef.current = true;
      try {
        const state = isAppHistoryState(event.state) ? event.state : null;
        if (state && user && AUTH_ENTRY_SCREENS.includes(state.screen as (typeof AUTH_ENTRY_SCREENS)[number])) {
          const mainState = { ...state, screen: 'main' as const, conversationId: null };
          applyHistoryState(mainState);
          if (canWriteAppHistory()) replaceAppHistory(mainState);
          return;
        }
        if (state) {
          applyHistoryState(state);
        }
      } finally {
        window.requestAnimationFrame(() => {
          popNavigationRef.current = false;
          // A callback can authenticate while popstate temporarily blocks routing.
          // Clearing a ref alone does not rerun the skipped auth navigation effect.
          setHistorySettlement(value => value + 1);
        });
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [user, applyHistoryState, replaceNavigation, popNavigationRef]);

  useEffect(() => {
    if (passwordRecoveryPending) {
      replaceNavigation('reset-password');
    }
  }, [passwordRecoveryPending, replaceNavigation]);

  useEffect(() => {
    if (loading || popNavigationRef.current) return;

    if(checkoutEntry){
      const entry=checkoutEntryDecision(checkoutEntry,{loading,signedIn:!!user,recovery:passwordRecoveryPending||currentScreen==='reset-password'});
      if(entry.settled){
        setCheckoutEntry(null);
        if(entry.product){replaceNavigation('tariffs');return;}
        clearCheckoutEntryUrl();
      }
    }

    if (passwordRecoveryPending || currentScreen === 'reset-password') return;

    if (!user) {
      // Came from the link in the confirmation email and was not let in, or signed in to a deleted room: the sign-in
      // screen, with a line saying why.
      if (currentScreen === 'welcome' && (hasAuthCallbackNotice() || hasRoomDeletedNotice())) {
        replaceNavigation('login');
        return;
      }
      if (PUBLIC_SCREENS.includes(currentScreen as (typeof PUBLIC_SCREENS)[number])) return;
      replaceNavigation('welcome');
      return;
    }

    if (AUTH_ENTRY_SCREENS.includes(currentScreen as (typeof AUTH_ENTRY_SCREENS)[number])) {
      // A page loaded anew (a reload for a new version, a swipe back from the payment page, a page the phone dropped) stays in the section the
      // person had open, when that section needs no conversation (src/lib/bootScreen.ts); every other start is the conversations.
      const back = takeBootScreen();
      if (back) {
        applyHistoryState(back);
        if (canWriteAppHistory()) replaceAppHistory(back);
        return;
      }
      replaceNavigation('main');
    }

    if (currentScreen === 'chat' && !currentConversation) {
      replaceNavigation('main');
    }
  }, [
    user,
    loading,
    passwordRecoveryPending,
    currentScreen,
    currentConversation,
    replaceNavigation,
    applyHistoryState,
    popNavigationRef,
    historySettlement,
    checkoutEntry,
  ]);

  async function handleEmergencyReset() {
    await emergencyResetAuth();
    replaceNavigation('login');
  }

  if (loading) {
    return (
      <div className={`min-h-screen ${theme.bg} flex flex-col items-center justify-center gap-4 px-6 text-center`}>
        <div className={`w-6 h-6 border-2 ${theme.spinnerBorder} ${theme.spinnerTop} rounded-full animate-spin`} />
        {showLoadingReset && (
          <div className="flex flex-col items-center gap-3 max-w-xs">
            <p className={`${theme.textMuted} text-sm font-light`}>
              Загрузка занимает слишком долго. Проверьте интернет или обновите страницу.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-4">
              <button
                type="button"
                onClick={() => reloadPage()}
                className={`${theme.textMuted} text-xs font-light underline underline-offset-4 decoration-dotted opacity-70 hover:opacity-100 transition-opacity duration-200`}
              >
                Обновить
              </button>
              <button
                type="button"
                onClick={() => void handleEmergencyReset()}
                className={`${theme.textMuted} text-xs font-light underline underline-offset-4 decoration-dotted opacity-70 hover:opacity-100 transition-opacity duration-200`}
              >
                Выйти
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }

  const renderScreen = () => {
    switch (currentScreen) {
      case 'welcome':   return <WelcomeScreen />;
      case 'login':     return <LoginScreen />;
      case 'reset-password': return <ResetPasswordScreen />;
      case 'register':    return <RegisterScreen />;
      case 'main':        return user ? <MainScreen /> : <WelcomeScreen />;
      case 'chat':      return user ? <ProtectedConversationScreen><ChatScreen /></ProtectedConversationScreen> : <WelcomeScreen />;
      case 'profile':   return user ? <ProfileScreen /> : <WelcomeScreen />;
      case 'conversation-guide': return user ? <ConversationGuideScreen /> : <WelcomeScreen />;
      case 'memory':    return user ? <ProtectedConversationScreen paid><MemoryScreen /></ProtectedConversationScreen> : <WelcomeScreen />;
      case 'tariffs':   return user ? <TariffsScreen /> : <WelcomeScreen />;
      case 'conversation-dynamics':
        return user ? <ProtectedConversationScreen paid={planHas('conversationDynamics')}><ConversationDynamicsScreen /></ProtectedConversationScreen> : <WelcomeScreen />;
      case 'conversation-notes':
        // The notes are the person's own, tied to no conversation: no conversation's lock stands before them.
        return user ? <ConversationNotesScreen /> : <WelcomeScreen />;
      case 'privacy':     return <PrivacyScreen key={user?.id??'public'} />;
      case 'disclaimer':  return <DisclaimerScreen />;
      case 'referral-rules': return <ReferralRulesScreen />;
      case 'terms':       return <TermsScreen />;
      case 'policy':      return <PrivacyPolicyScreen />;
      case 'consent':     return <ConsentScreen />;
      default:            return <WelcomeScreen />;
    }
  };

  return (
    <>
      {renderScreen()}
      {/* One walk for the whole application: it follows the person from screen to screen. */}
      <FirstVisitTour
        userId={user?.id ?? null}
        screen={currentScreen}
        ready={!!user && planLoaded}
        goBack={navigateBack}
        access={{ dynamics: planHas('conversationDynamics'), monthSummary: planHas('monthSummary'), voiceInput: planHas('voiceInput'), voiceChoice: planHas('voiceChoice') }}
      />
      {/* Inside the Android app only: a newer file of the app than the installed one. */}
      <AndroidUpdateNotice />
    </>
  );
}

/** The code on the app (when the person has set one) covers everything the app shows, its offers to pay included. */
function CodedApp({ children }: { children: React.ReactNode }) {
  const { user, signOut, passwordRecoveryPending } = useAuth();
  const { replaceNavigation, currentScreen } = useApp();
  return (
    <AppLockGate
      userId={user?.id ?? null}
      offer={!passwordRecoveryPending && currentScreen !== 'reset-password'}
      onPassword={async () => {
        await signOut({ resetAppCode: true });
        replaceNavigation('login');
      }}
    >
      {children}
    </AppLockGate>
  );
}

function App() {
  return (
    <AuthProvider>
      <PlanProvider>
        <AppProvider>
          <ThemeProvider>
            <ConversationLeaseProvider>
              <ProductUsageObserver />
              <CodedApp>
                <PaywallProvider>
                  <AppContent />
                </PaywallProvider>
              </CodedApp>
            </ConversationLeaseProvider>
            <PaymentTestReturnRouter />
            <BillingReturnRouter />
          </ThemeProvider>
        </AppProvider>
      </PlanProvider>
    </AuthProvider>
  );
}

export default App;
