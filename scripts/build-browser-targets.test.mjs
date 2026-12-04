import assert from 'node:assert/strict';
import {test} from 'node:test';
import {resolveConfig} from 'vite';
test('security-updated build retains the previous browser and module-worker compatibility floor',async()=>{
 const config=await resolveConfig({envFile:false},'build');
 assert.deepEqual(config.build.target,['es2020','edge88','firefox78','chrome87','safari14']);
 assert.equal(config.worker.format,'es');
});
