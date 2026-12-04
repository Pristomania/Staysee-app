import {build} from 'esbuild';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve,relative} from 'node:path';
const root=resolve(import.meta.dirname,'..');
const out=resolve(root,'.superpowers/payment-monitor-build');
mkdirSync(out,{recursive:true});
const sha=x=>createHash('sha256').update(x).digest('hex');
const result=await build({stdin:{contents:`import {buildLiveCheckout} from './supabase/functions/_shared/robokassaLiveCheckout.ts';
import {readFileSync} from 'node:fs';
const p=JSON.parse(readFileSync(0,'utf8'));
try {console.log(JSON.stringify(await buildLiveCheckout(p.snapshot,p.config,p.email)));}
catch {console.error('checkout_builder_unconfirmed');process.exitCode=1;}`,
resolveDir:root,sourcefile:'monitor-entry.mjs'},bundle:true,format:'esm',platform:'node',target:'node18',write:false,metafile:true});
const bundle=result.outputFiles[0].contents;
const sources={};
for(const name of Object.keys(result.metafile.inputs)){
 if(!name.endsWith('.ts'))continue;
 const path=relative(resolve(root,'supabase/functions'),resolve(root,name)).replaceAll('\\','/');
 if(!/^_shared\/[A-Za-z0-9_/-]+\.ts$/.test(path))throw Error('unexpected_builder_dependency');
 // Git worktrees on Windows use CRLF; production functions are LF.
 sources[path]=sha(readFileSync(resolve(root,name),'utf8').replaceAll('\r\n','\n'));
}
writeFileSync(resolve(out,'checkout-builder.mjs'),bundle);
writeFileSync(resolve(out,'builder-manifest.json'),JSON.stringify({bundleSha256:sha(bundle),sources},null,2));
console.log(JSON.stringify({output:out,sourceCount:Object.keys(sources).length}));
