// Compatibility entrypoint: even a direct legacy invocation uses the safe builder.
import {spawnSync} from 'node:child_process';
import {dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
const here=dirname(fileURLToPath(import.meta.url));
const result=spawnSync('python3',[resolve(here,'../../scripts/build-functions-safe.py'),...process.argv.slice(2)],{stdio:'inherit'});
if(result.error){console.error('FUNCTIONS_BUILD_REFUSED: safe builder unavailable');process.exit(1);}
process.exit(result.status??1);
