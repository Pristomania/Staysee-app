import type { ComponentType } from 'react';
import * as Screens from './index';
import { ProductUsageScreenView } from '../ProductUsageScreenView';

function wrap(Screen: ComponentType, screen: string) {
  return function MeasuredScreen() {
    return <div className="contents" data-usage-screen={screen}><ProductUsageScreenView screen={screen} /><Screen /></div>;
  };
}
export const WelcomeScreen = wrap(Screens.WelcomeScreen, 'welcome');
export const LoginScreen = wrap(Screens.LoginScreen, 'login');
export const ResetPasswordScreen = wrap(Screens.ResetPasswordScreen, 'reset-password');
export const RegisterScreen = wrap(Screens.RegisterScreen, 'register');
export const MainScreen = wrap(Screens.MainScreen, 'main');
export const ChatScreen = wrap(Screens.ChatScreen, 'chat');
export const ProfileScreen = wrap(Screens.ProfileScreen, 'profile');
export const ConversationGuideScreen = wrap(Screens.ConversationGuideScreen, 'conversation-guide');
export const MemoryScreen = wrap(Screens.MemoryScreen, 'memory');
export const ConversationDynamicsScreen = wrap(Screens.ConversationDynamicsScreen, 'conversation-dynamics');
export const ConversationNotesScreen = wrap(Screens.ConversationNotesScreen, 'conversation-notes');
export const PrivacyScreen = wrap(Screens.PrivacyScreen, 'privacy');
export const DisclaimerScreen = wrap(Screens.DisclaimerScreen, 'disclaimer');
export const TermsScreen = wrap(Screens.TermsScreen, 'terms');
export const PrivacyPolicyScreen = wrap(Screens.PrivacyPolicyScreen, 'policy');
export const ConsentScreen = wrap(Screens.ConsentScreen, 'consent');
export const TariffsScreen = wrap(Screens.TariffsScreen, 'tariffs');
export const ReferralRulesScreen = wrap(Screens.ReferralRulesScreen, 'referral-rules');
