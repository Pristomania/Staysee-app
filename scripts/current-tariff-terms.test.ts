import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {existsSync} from 'node:fs';
import {ThemeProvider} from '../src/context/ThemeContext';
(globalThis as unknown as {React:typeof React}).React=React;
const path=new URL('../src/components/payments/CurrentTariffTerms.tsx',import.meta.url);
test('only the current tariff exposes one pinned subscription and refund terms link',async()=>{
 const lib=existsSync(path)?await import(path.href):null;assert.ok(lib,'current tariff legal footer missing');
 const original=Object.getOwnPropertyDescriptor(globalThis,'localStorage');Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:()=>null}});
 try{
  const render=(current:boolean)=>renderToStaticMarkup(React.createElement(ThemeProvider,{children:React.createElement(lib.CurrentTariffTerms,{current})}));
  assert.equal(render(false),'');const html=render(true);assert.equal((html.match(/<a /g)??[]).length,1);assert.match(html,/Условия подписки и возврата/);assert.match(html,/https:\/\/stayseeai.online\/offer-v1\.17-/);assert.doesNotMatch(html,/<button|Настройки подписки/);
 }finally{if(original)Object.defineProperty(globalThis,'localStorage',original);else Reflect.deleteProperty(globalThis,'localStorage');}
});
