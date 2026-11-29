import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { limitErrorMessage, reportSpendLimit, sendAiMessage } from '../src/lib/ai/client';
import { messageLengthHint, messageLengthState } from '../src/lib/messageLimits';

const answering = (status: number, body: unknown) => {
  const sent: Array<Record<string, unknown>> = [];
  return {
    sent,
    deps: {
      getAccessToken: async () => 'token',
      getPublicConfig: () => ({ url: 'http://local', anonKey: 'anon' }),
      fetch: (async (_url: string, init: { body: string }) => {
        sent.push(JSON.parse(init.body));
        return new Response(JSON.stringify(body), { status });
      }) as unknown as typeof fetch,
    },
  };
};
const send = (deps: ReturnType<typeof answering>['deps'], extra: Record<string, unknown> = {}) =>
  sendAiMessage({ message: `проверка ${Math.random()}`, conversationId: 'c', userId: 'u', requestId: 'r', ...extra }, deps);

describe('what the app says when a limit of the plan refuses', () => {
  it('offers «Сообщить в поддержку» only with the beta pause', async () => {
    const paused = await send(answering(429, { content: 'Приложение пока в бета-тестировании.', supportReport: true }).deps);
    assert.deepEqual([paused.status, paused.supportReport, paused.userMessage], ['rate_limit', true, 'Приложение пока в бета-тестировании.']);
    const spent = await send(answering(429, { content: 'Сообщения закончились.' }).deps);
    assert.equal(spent.supportReport, undefined);
  });

  it('asks to split a long message, and names the files and pictures of the month', async () => {
    const long = await send(answering(400, { error: 'message_too_long', maxChars: 2000 }).deps);
    assert.deepEqual([long.status, long.userMessage], ['limit_error', 'Сообщение длиннее 2 000 знаков. Раздели на части.']);
    const files = await send(answering(422, { error: 'files_month_limit', limit: 10 }).deps);
    assert.deepEqual([files.status, files.userMessage], ['limit_error', 'Файлы на этот месяц закончились: 10 из 10.']);
    assert.equal(limitErrorMessage({ error: 'images_month_limit', left: 2 }), 'Картинок на этот месяц осталось 2. Прикрепи меньше.');
    assert.equal(limitErrorMessage({ error: 'images_month_limit', left: 0 }), 'Картинки на этот месяц закончились. Опиши словами.');
    assert.equal(limitErrorMessage({ error: 'images_invalid' }), null);
    const other = await send(answering(400, { error: 'message is required' }).deps);
    assert.equal(other.status, 'http_error');
  });

  it('tells the server how the message came to be, and nothing for a typed one', async () => {
    const typed = answering(200, { content: 'ответ' });
    await send(typed.deps);
    await send(typed.deps, { inputKind: 'typed' });
    await send(typed.deps, { inputKind: 'file' });
    assert.deepEqual(typed.sent.map((body) => body.inputKind), [undefined, undefined, 'file']);
  });

  it('says the report went only when the server says so', async () => {
    const ok = answering(200, { reported: true });
    assert.equal(await reportSpendLimit(ok.deps), true);
    assert.deepEqual(ok.sent, [{ capabilities: 'report_limit' }]);
    assert.equal(await reportSpendLimit(answering(200, { reported: false }).deps), false);
    assert.equal(await reportSpendLimit(answering(500, {}).deps), false);
  });

  it('measures the box against the limit of that kind', () => {
    assert.equal(messageLengthState('я'.repeat(2000), 2000).tooLong, false);
    assert.equal(messageLengthHint(messageLengthState('я'.repeat(2001), 2000)), 'Слишком длинно: 2 001 из 2 000. Раздели на части.');
  });
});
