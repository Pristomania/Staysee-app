import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {ThemeProvider,type ThemeName} from '../../src/context/ThemeContext';

/** SSR test utility only. Never reads a person's real browser storage. */
export function renderWithTheme(node:React.ReactNode,theme:ThemeName='deep'){
 const original=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
 Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:()=>theme}});
 try{return renderToStaticMarkup(React.createElement(ThemeProvider,{children:node}));}
 finally{if(original)Object.defineProperty(globalThis,'localStorage',original);else Reflect.deleteProperty(globalThis,'localStorage');}
}
