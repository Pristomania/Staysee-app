import { USAGE_CONTROLS } from './productUsageControls.ts';
import { USAGE_CONTROL_SCREENS } from './productUsageControlScreens.ts';
import { SEMANTIC_USAGE_DEFINITIONS } from './productUsageDefinitions.ts';
/** Only public, static labels belong here. Never derive an identifier from user data or DOM text. */
export const USAGE_SCREENS: Record<string, string> = {
  welcome: 'Добро пожаловать', greeting: 'Знакомство', login: 'Вход', register: 'Регистрация',
  'reset-password': 'Восстановление доступа', main: 'Беседы', chat: 'Чат', profile: 'Контекст и настройки',
  'conversation-guide': 'Как начать беседу', memory: 'Память', 'conversation-dynamics': 'Динамика',
  'conversation-notes': 'Заметки', tariffs: 'Тарифы', privacy: 'Приватность', disclaimer: 'Дисклеймер',
  terms: 'Оферта', policy: 'Политика данных', consent: 'Согласие', 'referral-rules': 'Правила реферальной программы',
  'access-gate': 'Доступ к разделу',
  'app-lock': 'Блокировка приложения',
};
const AUTH_SCREENS = ['main', 'chat', 'profile', 'conversation-guide', 'memory', 'conversation-dynamics', 'conversation-notes', 'tariffs', 'access-gate'];
const DIRECT: Record<string, string> = { WelcomeScreen: 'welcome', GreetingScreen: 'greeting', LoginScreen: 'login', RegisterScreen: 'register',
  ResetPasswordScreen: 'reset-password', MainScreen: 'main', ChatScreen: 'chat', ProfileScreen: 'profile', ConversationGuideScreen: 'conversation-guide',
  MemoryScreen: 'memory', ConversationDynamicsScreen: 'conversation-dynamics', ConversationNotesScreen: 'conversation-notes', TariffsScreen: 'tariffs', PrivacyScreen: 'privacy', ReferralRulesScreen: 'referral-rules' };
export function usageActionScreens(action: string): string[] {
  if (Object.prototype.hasOwnProperty.call(SEMANTIC_USAGE_DEFINITIONS, action)) return [...(SEMANTIC_USAGE_DEFINITIONS[action].screens??['chat'])];
  if (action === 'screen.view' || action.startsWith('screen.')) return Object.keys(USAGE_SCREENS);
  if (action.startsWith('guide.')) return ['conversation-guide'];
  const component = action.split('.')[0];
  if (DIRECT[component]) return [DIRECT[component]];
  if (['App', 'UpdateNotice'].includes(component)) return Object.keys(USAGE_SCREENS);
  if(component==='PublicLegalLinks')return Object.keys(USAGE_SCREENS);
  if (component === 'ConversationAccessGate') return ['access-gate'];
  if (component === 'AppLockGate') return ['app-lock'];
  if (component === 'AppLockSection') return ['profile', 'app-lock'];
  if (component === 'CrossMemoryToggle') return ['profile','memory'];
  if (component === 'DeleteRoomSection') return ['profile'];
  if (['ImagesConsentCard', 'ListenButton', 'MessageFeedback', 'ShortMessageNotice', 'SupportReport', 'VoiceDictationBar', 'VoiceDownloadConsent', 'VoiceMinutesNotice', 'VoicePreparingBar'].includes(component)) return ['chat'];
  if (['PaymentTestPanel', 'PaymentOutcomeCard', 'PurchaseReviewCard'].includes(component)) return AUTH_SCREENS;
  return USAGE_CONTROL_SCREENS[component] ?? AUTH_SCREENS;
}
export const USAGE_VARIANTS: Record<string, Record<string, string>> = {
  'TariffsScreen.button.3': {basic:'Стэйси тебя помнит',premium:'Стэйси тебя знает'},
  'BillingPackCard.button.2': {pack100:'100 сообщений',voice60:'60 минут голоса'},
  'CabinetRow.button.1': { tariffs:'Тарифы и лимиты',dynamics:'Динамика бесед',notes:'Записки',memory:'Память бесед',guide:'Как начать беседу',documents:'Документы',terms:'Оферта',privacy:'Конфиденциальность',policy:'Политика данных',consent:'Согласие',disclaimer:'Дисклеймер' },
  'ConversationHubNav.button.1': { chat: 'Беседа', memory: 'Память', dynamics: 'Динамика', notes: 'Заметки' },
  'PublicLegalLinks.a.1': { terms: 'Оферта', policy: 'Политика данных', consent: 'Согласие', pricing: 'Тарифы', contacts: 'Контакты', referralRules:'Правила реферальной программы' },
  'ThemePicker.button.1': { deep: 'Ночь', light: 'Тишина', mist: 'Туман' },
  'ProfileScreen.button.1': { dynamics: 'Динамика бесед', notes: 'Записки', memory: 'Память бесед', guide: 'Как начать беседу', documents: 'Документы', terms: 'Оферта', privacy: 'Конфиденциальность', policy: 'Политика данных', consent: 'Согласие', disclaimer: 'Дисклеймер' },
  'PrivacyScreen.button.4': { terms: 'Оферта', policy: 'Политика данных', consent: 'Согласие', disclaimer: 'Дисклеймер' },
  'ConversationNotesScreen.button.6': { insight: 'Открытие', tension: 'Напряжение' },
  'ConversationNotesScreen.button.9': { insight: 'Открытия', tension: 'Напряжения' },
};
export const GUIDE_USAGE: Record<string, readonly string[]> = {
  tired: ['rest', 'quiet', 'pleasant', 'tired-example'], worries: ['sleep', 'reply', 'news', 'worries-example'],
  couple: ['routine', 'argument', 'unspoken', 'couple-example'], self: ['awkward', 'praise', 'comparison', 'self-example'],
  boundaries: ['yes', 'refusal', 'help', 'boundaries-example'], loneliness: ['contacts', 'fine', 'first', 'loneliness-example'],
  everyday: ['success', 'day', 'conversation'], parents: ['mother', 'decision', 'care', 'parents-example'],
  work: ['afterwork', 'income', 'spending', 'work-example'], breakup: ['write', 'checking', 'evening', 'breakup-example'],
  parenting: ['snap', 'alone', 'interview', 'parenting-example'], direction: ['wants', 'achievement', 'change', 'direction-example'],
  feelings: ['sharp', 'hurt', 'nothing', 'feelings-example'], support: ['unload', 'thought', 'control', 'step'],
  open: ['unsure'],
};
export const USAGE_ACTIONS: Record<string, string> = {
  ...Object.fromEntries(Object.entries(SEMANTIC_USAGE_DEFINITIONS).map(([id,d]) => [id,d.label])),
  ...USAGE_CONTROLS,
  ...Object.fromEntries(Object.entries(USAGE_VARIANTS).flatMap(([base, variants]) => Object.entries(variants).map(([variant, label]) => [`${base}.${variant}`, `${USAGE_CONTROLS[base]?.split(' · ')[0]} · ${label}`]))),
  'screen.view': 'Открыть раздел', 'guide.copy': 'Скопировать', 'guide.conversations': 'К беседам',
  'guide.topic': 'Открыть тему', 'guide.example': 'Открыть пример',
  'guide.topic.close': 'Свернуть тему',
};
export type UsageOutcome = 'view' | 'click' | 'success' | 'error' | 'cancelled' | 'blocked';
export interface ProductUsageEvent {
  screen: string; action: string; outcome: UsageOutcome; topic?: string; example?: string;
}
const OWN = (obj: object, key: string) => Object.prototype.hasOwnProperty.call(obj, key);
export function parseUsageEvent(input: unknown): ProductUsageEvent | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const e = input as Record<string, unknown>;
  if (Object.keys(e).some(k => !['screen', 'action', 'outcome', 'topic', 'example'].includes(k))) return null;
  if (typeof e.screen !== 'string' || !OWN(USAGE_SCREENS, e.screen) || typeof e.action !== 'string' || !OWN(USAGE_ACTIONS, e.action)) return null;
  if (typeof e.outcome !== 'string' || !['view', 'click', 'success', 'error', 'cancelled','blocked'].includes(e.outcome)) return null;
  if ((e.action === 'screen.view') !== (e.outcome === 'view')) return null;
  if (!usageActionScreens(e.action).includes(e.screen)) return null;
  const definition = SEMANTIC_USAGE_DEFINITIONS[e.action];
  const allowed=definition?.outcomes??(e.action==='guide.copy'?['click','success','error']:e.action==='screen.view'?['view']:['click']);
  if (!allowed.includes(e.outcome)) return null;
  const guide = e.action.startsWith('guide.');
  if (guide && e.screen !== 'conversation-guide') return null;
  if (e.topic !== undefined && (!guide || typeof e.topic !== 'string' || !OWN(GUIDE_USAGE, e.topic))) return null;
  if (e.example !== undefined && (typeof e.example !== 'string' || typeof e.topic !== 'string' || !GUIDE_USAGE[e.topic]?.includes(e.example))) return null;
  if (!guide && (e.topic !== undefined || e.example !== undefined)) return null;
  return { screen: e.screen, action: e.action, outcome: e.outcome as UsageOutcome,
    ...(e.topic === undefined ? {} : { topic: e.topic as string }), ...(e.example === undefined ? {} : { example: e.example as string }) };
}
