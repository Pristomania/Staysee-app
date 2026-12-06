import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {build} from 'esbuild';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {messageCounter} from '../src/lib/messageCounter';
import {renderWithTheme} from './lib/render-themed';
// Owner's remark of 05.12.2026: "Стейси тебя знает · Осталось 700 из 700 сообщений" ran as one block that broke wherever the screen ended, and the
// voice line was smaller than the rest. Tariff, messages, bought messages and voice are now lines of their own in one size.
// The real block is rendered; only the voice client (it needs the site's environment) is replaced by a line that takes the class it is given.
const root=resolve(import.meta.dirname,'..');
const NOW=new Date('2026-12-05T12:00:00Z');
type Pack={messages_left:number;expires_at:string};
const counter=(packs:Pack[])=>messageCounter({tier:'premium',period_requests_used:0,period_started_at:'2026-12-04T12:00:00Z'},NOW,packs)!;
const BOUGHT:Pack[]=[{messages_left:100,expires_at:'2027-06-01T00:00:00Z'}];
async function render(packs:Pack[],renewal=''){
 await build({entryPoints:['src/components/UsageSummary.tsx'],bundle:true,format:'esm',platform:'node',jsx:'automatic',outfile:'.superpowers/usage-summary-render.mjs',external:['react','react/*'],define:{'import.meta.env':'{}'},plugins:[{name:'voice-stub',setup(b){
  b.onResolve({filter:/ThemeContext$/},()=>({path:pathToFileURL(resolve(root,'src/context/ThemeContext.tsx')).href,external:true}));
  b.onResolve({filter:/VoiceMinutesLine$/},args=>({path:args.path,namespace:'fixture'}));
  b.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:`import React from 'react';export const VoiceMinutesLine=({className})=>React.createElement('p',{className},'Голос: осталось 60 из 60 минут');`,loader:'js',resolveDir:root}));
 }}]});
 const {UsageSummary}=await import(pathToFileURL(resolve(root,'.superpowers/usage-summary-render.mjs')).href+'?'+Math.random());
 return renderWithTheme(React.createElement(UsageSummary,{label:'Стейси тебя знает',counter:counter(packs),renewal,userId:null}));
}
const paragraphs=(html:string)=>[...html.matchAll(/<p class="([^"]*)">(.*?)<\/p>/g)].map(m=>({cls:m[1],text:m[2]}));
test('the tariff, the messages left and the voice are separate lines, not one run-on block',async()=>{
 const html=await render([]);
 assert.deepEqual(paragraphs(html).map(p=>p.text),['Тариф: Стейси тебя знает','Осталось 700 из 700 сообщений','Голос: осталось 60 из 60 минут']);
 assert.doesNotMatch(html,/знает\s*·/);
});
test('bought messages get a line only when there are some',async()=>{
 assert.doesNotMatch(await render([]),/Докупленных/);
 assert.deepEqual(paragraphs(await render(BOUGHT)).map(p=>p.text),['Тариф: Стейси тебя знает','Осталось 700 из 700 сообщений','Докупленных: 100 сообщений','Голос: осталось 60 из 60 минут']);
});
test('the voice comes before the date the plan is paid to, and every line, the voice one included, is of one size',async()=>{
 const lines=paragraphs(await render(BOUGHT,'Оплачен до 4 января 2027 г.'));
 assert.deepEqual(lines.map(p=>p.text),['Тариф: Стейси тебя знает','Осталось 700 из 700 сообщений','Докупленных: 100 сообщений','Голос: осталось 60 из 60 минут','Оплачен до 4 января 2027 г.']);
 const sizes=lines.map(p=>p.cls.match(/text-(?:xs|sm|base|lg)/)?.[0]);
 assert.ok(sizes.every(size=>size==='text-sm'),`sizes: ${sizes.join(',')}`);
});
// 06.12.2026: the card with the limits is no longer at the top of the cabinet (a row «Тарифы и лимиты» opens the screen «Тарифы»), so the one
// block of the counter lives on the tariffs screen only; the cabinet must not bring back a counter of its own.
test('the tariffs screen uses the one block, the cabinet has none of its own, and nobody joins the tariff and the counter',()=>{
 for(const name of ['ProfileScreen','TariffsScreen']){
  const source=readFileSync(new URL(`../src/components/screens/${name}.tsx`,import.meta.url),'utf8');
  if(name==='TariffsScreen')assert.match(source,/<UsageSummary/,`${name} uses UsageSummary`);
  else assert.doesNotMatch(source,/<UsageSummary/,`${name} leaves the counter to the tariffs screen`);
  assert.doesNotMatch(source,/\.label\} · \{counterLine/,`${name} does not join the tariff and the counter`);
  assert.doesNotMatch(source,/<VoiceMinutesLine/,`${name} leaves the voice line to the shared block`);
 }
});
