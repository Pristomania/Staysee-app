import test from'node:test';import assert from'node:assert/strict';import{existsSync}from'node:fs';import React from'react';import{renderToStaticMarkup}from'react-dom/server';import{ThemeProvider}from'../src/context/ThemeContext';
const path=new URL('../src/components/marketing/MarketingConsentControl.tsx',import.meta.url),lib=existsSync(path)?await import(path.href):null;
test('marketing permission is a separate unchecked optional control with the identifiable sender and revocation text',()=>{
 assert.ok(lib,'missing optional marketing control');const previous=Object.getOwnPropertyDescriptor(globalThis,'localStorage');Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:()=>null,setItem:()=>{},removeItem:()=>{}}});let html:string;
 try{html=renderToStaticMarkup(React.createElement(ThemeProvider,null,React.createElement(lib.MarketingConsentControl,{checked:false,onChange:()=>{}})));}finally{if(previous)Object.defineProperty(globalThis,'localStorage',previous);else Reflect.deleteProperty(globalThis,'localStorage');}
 const input=html.match(/<input[^>]*type="checkbox"[^>]*>/)?.[0];assert.ok(input);assert.doesNotMatch(input,/\brequired\b|\bchecked\b/);assert.match(html,/Новостные и рекламные рассылки/);assert.match(html,/332709365323/);assert.match(html,/отозвать/);assert.match(html,/не является условием регистрации/);
});
