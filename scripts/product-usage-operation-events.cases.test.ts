import assert from 'node:assert/strict';
import test from 'node:test';
import { parseUsageEvent } from '../supabase/functions/_shared/productUsageCatalog';
import { createUsageOperation } from '../src/lib/productUsage/operations';
import { createVoiceDictationController } from '../src/lib/voiceDictationController';
import { createSpeechPlayer } from '../src/lib/voice/speechPlayer';

test('copy and voice have permitted outcomes, but clients cannot supply quantities or tariff', () => {
  assert.deepEqual(parseUsageEvent({screen:'chat',action:'chat.copy',outcome:'success'}), {screen:'chat',action:'chat.copy',outcome:'success'});
  assert.ok(parseUsageEvent({screen:'chat',action:'voice.listen.operation',outcome:'cancelled'}));
  for (const extra of [{seconds:50},{tier:'premium'},{text:'private'},{messageId:'private'}])
    assert.equal(parseUsageEvent({screen:'chat',action:'chat.copy',outcome:'success',...extra}), null);
  assert.equal(parseUsageEvent({screen:'chat',action:'chat.send.click',outcome:'success'}), null);
});

test('one operation emits a start and only its first terminal outcome', () => {
  const events: unknown[] = [];
  const end = createUsageOperation('voice.listen.operation', e=>events.push(e));
  end('cancelled'); end('success'); end('error');
  assert.deepEqual(events, [{screen:'chat',action:'voice.listen.operation',outcome:'click'},
    {screen:'chat',action:'voice.listen.operation',outcome:'cancelled'}]);
});

test('an unavailable telemetry sink cannot break the operation', () => {
  assert.doesNotThrow(() => createUsageOperation('chat.copy',()=>{throw Error('offline');})('success'));
});

test('dictation duplicate start and late end after cancellation have one measured outcome', async () => {
  const events: unknown[] = [];
  let end = () => {};
  const options = {adapter:{supported:true, start: async (cb: {onEnd():void}) => {
    end = cb.onEnd; return {stop(){},dispose(){}};
  }}, beginOperation: () => createUsageOperation('voice.dictation.operation',e=>events.push(e))};
  const controller = createVoiceDictationController(options);
  await controller.start(''); await controller.start('');
  controller.cancel(); end(); controller.dispose();
  assert.deepEqual(events, [{screen:'chat',action:'voice.dictation.operation',outcome:'click'},
    {screen:'chat',action:'voice.dictation.operation',outcome:'cancelled'}]);
});

test('failed audio context is a measured listening failure without reading message identity', () => {
  const events: unknown[] = [];
  const deps = {speak:async()=>new Response(),createContext:()=>{throw Error('disabled');},
    beginOperation:()=>createUsageOperation('voice.listen.operation',e=>events.push(e))};
  createSpeechPlayer(deps).toggle('private-message');
  assert.deepEqual(events, [{screen:'chat',action:'voice.listen.operation',outcome:'click'},
    {screen:'chat',action:'voice.listen.operation',outcome:'error'}]);
});
