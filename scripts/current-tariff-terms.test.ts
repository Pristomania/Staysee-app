import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {existsSync} from 'node:fs';
import {ThemeProvider} from '../src/context/ThemeContext';
import {OFFER_META} from '../src/content/legal/offer';
(globalThis as unknown as {React:typeof React}).React=React;
const path=new URL('../src/components/payments/CurrentTariffTerms.tsx',import.meta.url);
test('only the current tariff exposes one pinned subscription and refund terms link',async()=>{
 const lib=existsSync(path)?await import(path.href):null;assert.ok(lib,'current tariff legal footer missing');
 const original=Object.getOwnPropertyDescriptor(globalThis,'localStorage');Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:()=>null}});
 try{
  const render=(current:boolean)=>renderToStaticMarkup(React.createElement(ThemeProvider,{children:React.createElement(lib.CurrentTariffTerms,{current})}));
  assert.equal(render(false),'');const html=render(true);assert.equal((html.match(/<a /g)??[]).length,1);assert.match(html,/Условия подписки и возврата/);assert.ok(html.includes(`https://stayseeai.online/offer-v${OFFER_META.version}-${OFFER_META.sha256.slice(0,12)}.html`));assert.doesNotMatch(html,/<button|Настройки подписки/);
 }finally{if(original)Object.defineProperty(globalThis,'localStorage',original);else Reflect.deleteProperty(globalThis,'localStorage');}
});

test('the relocated small-print link stays readable in light and dark themes',async()=>{
 const lib=await import(path.href),original=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
 const luminance=(hex:string)=>{const v=[0,2,4].map(i=>parseInt(hex.slice(i,i+2),16)/255).map(v=>v<=0.04045?v/12.92:((v+0.055)/1.055)**2.4);return v[0]*0.2126+v[1]*0.7152+v[2]*0.0722;};
 try{for(const [theme,bg] of [['deep','0e1117'],['light','f7f4ef']] as const){
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:(key:string)=>key==='staysee-theme'?theme:null}});
  const html=renderToStaticMarkup(React.createElement(ThemeProvider,{children:React.createElement(lib.CurrentTariffTerms,{current:true})}));
  const color=html.match(/text-\[#([a-f0-9]{6})\]/i);assert.ok(color);const a=luminance(color[1]),b=luminance(bg);assert.ok((Math.max(a,b)+0.05)/(Math.min(a,b)+0.05)>=4.5,theme+' legal-link contrast');
 }}finally{if(original)Object.defineProperty(globalThis,'localStorage',original);else Reflect.deleteProperty(globalThis,'localStorage');}
});
