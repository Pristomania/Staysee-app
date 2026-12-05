import test from'node:test';import assert from'node:assert/strict';import React from'react';
import{build}from'esbuild';import{resolve}from'node:path';import{pathToFileURL}from'node:url';
import{renderWithTheme}from'./lib/render-themed';
// Render the real tariff screen. Only app/session/network boundaries are replaced.
test('beta price explanation follows all tariff and extra-package cards in the actual screen',async()=>{
 const root=resolve(import.meta.dirname,'..');
 await build({entryPoints:['src/components/screens/TariffsScreen.tsx'],bundle:true,format:'esm',platform:'node',jsx:'automatic',outfile:'.superpowers/tariffs-footer-render.mjs',external:['react','react/*','lucide-react'],define:{'import.meta.env':'{}'},plugins:[{name:'isolated-screen-boundaries',setup(b){
  b.onResolve({filter:/ThemeContext$/},()=>({path:pathToFileURL(resolve(root,'src/context/ThemeContext.tsx')).href,external:true}));
  b.onResolve({filter:/(?:AppContext|PlanContext|AuthContext|BillingPaymentEntry|PaymentTestEntry|VoiceMinutesLine|\/layout)$/},args=>({path:args.path,namespace:'fixture'}));
  b.onLoad({filter:/.*/,namespace:'fixture'},args=>{
   const name=args.path.split('/').at(-1);
   const contents=name==='AppContext'?`export const useApp=()=>({navigateBack:()=>{}});`:name==='AuthContext'?`export const useAuth=()=>({user:null});`:name==='PlanContext'?`export const usePlan=()=>({tier:'free',plan:{label:'Знакомство'},counter:null,loaded:true,freeRenewable:false,verificationError:false,checking:false,refresh:async()=>{}});`:name==='layout'?`import React from 'react';export const StickyScreenLayout=({header,children})=>React.createElement('main',null,header,children);export const ScreenBackHeader=()=>null;`:`export const ${name}=()=>null;`;
   return{contents,loader:'js',resolveDir:root};
  });
 }}]});
 const old=Object.getOwnPropertyDescriptor(globalThis,'window');Object.defineProperty(globalThis,'window',{configurable:true,value:{location:{search:''}}});
 try{
  const {TariffsScreen}=await import(pathToFileURL(resolve(root,'.superpowers/tariffs-footer-render.mjs')).href);
  const html=renderWithTheme(React.createElement(TariffsScreen));
  const footer=html.indexOf('data-beta');assert.ok(footer>html.lastIndexOf('data-plan='));assert.ok(footer>html.indexOf('data-pack-voice'));assert.ok(footer>html.indexOf('data-pack='));
  assert.equal((html.match(/data-beta/g)??[]).length,1);assert.match(html.slice(footer),/Идёт бета-тестирование/);
  // Owner's wish of 05.12.2026: the subscription and refund terms are ONE link at the very bottom, below every tariff and extra-package card and just above the beta note.
  const terms=html.indexOf('Условия подписки и возврата');assert.ok(terms>=0,'the terms link is on the screen');
  assert.equal((html.match(/Условия подписки и возврата/g)??[]).length,1);
  assert.ok(terms>html.lastIndexOf('data-plan='));assert.ok(terms>html.indexOf('data-pack-voice'));assert.ok(terms>html.indexOf('data-pack='));assert.ok(terms<footer);
  assert.equal(html.slice(terms,html.lastIndexOf('<p',footer)).match(/<(section|p|ul|button)[ >]/g)?.length??0,0,'nothing between the terms link and the beta note');
 }finally{if(old)Object.defineProperty(globalThis,'window',old);else Reflect.deleteProperty(globalThis,'window');}
});
