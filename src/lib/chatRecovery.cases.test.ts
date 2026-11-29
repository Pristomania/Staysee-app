/**
 * A reply that did not reach the app may be saved by the server (migration 127): the app looks for it before it says
 * that nothing came.
 * Run: npx tsx src/lib/chatRecovery.cases.test.ts
 */
import { waitForSavedTurn } from './chatTurn';

function assert(condition: unknown, message = 'assertion failed'): asserts condition {
  if (!condition) throw new Error(message);
}

const message = (sender: 'user' | 'ai', content: string) => ({ id: sender, conversation_id: 'c', sender, content, created_at: '' });
const pauses: number[] = [];
const sleep = async (ms: number) => { pauses.push(ms); };

async function run() {
  let asked = 0;
  const later = await waitForSavedTurn(async () => {
    asked += 1;
    return asked < 3 ? { user: null, ai: null } : { user: message('user', 'я'), ai: message('ai', 'ответ') };
  }, { attempts: 5, delayMs: 3000, sleep });
  assert(later?.ai.content === 'ответ' && later.user?.content === 'я' && asked === 3, 'found on the third look');
  assert(pauses.join() === '3000,3000', 'a pause between looks, none before the first');

  asked = 0;
  assert(await waitForSavedTurn(async () => { asked += 1; return { user: null, ai: null }; }, { attempts: 1, sleep }) === null && asked === 1, 'one look and no more');
  assert(await waitForSavedTurn(async () => { throw new Error('offline'); }, { attempts: 2, delayMs: 1, sleep }) === null, 'no connection: nothing found, nothing thrown');
  assert(await waitForSavedTurn(async () => ({ user: message('user', 'я'), ai: message('ai', '  ') }), { attempts: 1, sleep }) === null, 'an empty reply is no reply');
  asked = 0;
  let wanted = true;
  assert(await waitForSavedTurn(async () => { asked += 1; wanted = false; return { user: null, ai: null }; }, { attempts: 5, delayMs: 1, sleep, stillWanted: () => wanted }) === null && asked === 1, 'stops when the person has moved on');
  console.log('chatRecovery.cases.test.ts OK');
}
void run().catch((error) => { console.error(error); throw error; });
