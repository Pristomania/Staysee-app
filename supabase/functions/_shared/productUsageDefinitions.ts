import { USAGE_CONTROLS } from './productUsageControls.ts';

export interface UsageDefinition {
  label: string;
  group: string;
  source: 'client' | 'server';
  outcomes: readonly string[];
  unit: 'count' | 'seconds';
  semanticVersion: string;
}
const operation = (label: string, group: string): UsageDefinition => ({label, group, source:'client',
  outcomes:['click','success','error','cancelled'], unit:'count', semanticVersion:'2'});
export const SEMANTIC_USAGE_DEFINITIONS: Record<string, UsageDefinition> = {
  'chat.send.click': {...operation('Чат · Нажать «Отправить»','chat'), outcomes:['click']},
  'chat.send.attempt': {...operation('Чат · Попытка отправки','chat'), outcomes:['click']},
  'chat.send.blocked': {...operation('Чат · Перейти к тарифам из закрытой отправки','chat'), outcomes:['click']},
  'chat.copy': operation('Чат · Копирование ответа','chat'),
  'voice.dictation.operation': operation('Голос · Диктовка','voice'),
  'voice.listen.operation': operation('Голос · Прослушивание','voice'),
};
export const USAGE_DEFINITIONS: Record<string, UsageDefinition> = {
  ...Object.fromEntries(Object.entries(USAGE_CONTROLS).map(([id,label]) => [id, {
    label, group:id.split('.')[0], source:'client', outcomes:['click'], unit:'count', semanticVersion:'1',
  } satisfies UsageDefinition])),
  ...SEMANTIC_USAGE_DEFINITIONS,
};
