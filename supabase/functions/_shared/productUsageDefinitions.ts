import { USAGE_CONTROLS } from './productUsageControls.ts';

export interface UsageDefinition {
  label: string;
  group: string;
  source: 'client' | 'server';
  outcomes: readonly string[];
  unit: 'count' | 'seconds';
  semanticVersion: string;
  screens?: readonly string[];
}
const operation = (label: string, group: string): UsageDefinition => ({label, group, source:'client',
  outcomes:['click','success','error','cancelled','blocked'], unit:'count', semanticVersion:'2'});
const click=(label:string,group:string,screen='chat'):UsageDefinition=>({...operation(label,group),outcomes:['click'],screens:[screen]});
export const SEMANTIC_USAGE_DEFINITIONS: Record<string, UsageDefinition> = {
  'access.back':click('Закрытый раздел · Назад','access','access-gate'),
  'app.lock.biometric':click('Блокировка · Открыть отпечатком','security','app-lock'),
  'app.lock.password':click('Блокировка · Войти с паролем','security','app-lock'),
  'voice.dictation.click':click('Чат · Начать голосовой ввод','voice'),
  'chat.answer.stop':click('Чат · Остановить ответ','chat'),
  'chat.answer.pending':click('Чат · Индикатор «Стэйси отвечает» (отключён)','chat'),
  'dynamics.entry.save':click('Динамика · Сохранить обзор','dynamics','conversation-dynamics'),
  'dynamics.entry.cancel':click('Динамика · Отменить редактирование','dynamics','conversation-dynamics'),
  'memory.legacy.chat.expand':click('Память · Старая память беседы','memory','memory'),
  'memory.scope.expand':click('Память · Где использовать память','memory','memory'),
  'chat.send.click': {...operation('Чат · Нажать «Отправить»','chat'), outcomes:['click']},
  'chat.send.attempt': operation('Чат · Запрос отправки (результат на устройстве)','chat'),
  'chat.send.blocked': {...operation('Чат · Перейти к тарифам из закрытой отправки','chat'), outcomes:['click']},
  'chat.copy': operation('Чат · Копирование сообщения (общая метка)','chat'),
  'chat.copy.user':operation('Чат · Копирование своего сообщения','chat'),
  'chat.copy.assistant':operation('Чат · Копирование ответа Стэйси','chat'),
  'referral.copy.link':{...operation('Приглашение · Копирование ссылки','referral'),screens:['tariffs']},
  'referral.copy.invitation':{...operation('Приглашение · Копирование текста приглашения','referral'),screens:['tariffs']},
  'referral.share':{...operation('Приглашение · Передача системному меню','referral'),screens:['tariffs']},
  'voice.dictation.operation': operation('Голос · Диктовка','voice'),
  'voice.listen.operation': operation('Голос · Прослушивание','voice'),
};
export const USAGE_DEFINITIONS: Record<string, UsageDefinition> = {
  ...Object.fromEntries(Object.entries(USAGE_CONTROLS).map(([id,label]) => [id, {
    label, group:id.split('.')[0], source:'client', outcomes:['click'], unit:'count', semanticVersion:'1',
  } satisfies UsageDefinition])),
  ...SEMANTIC_USAGE_DEFINITIONS,
};
