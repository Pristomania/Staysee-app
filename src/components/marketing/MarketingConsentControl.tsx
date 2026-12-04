import React from'react';
import{useTheme}from'../../context/ThemeContext';
import{EMAIL_MARKETING_TEXT}from'../../content/marketingConsent';
export function MarketingConsentControl({checked,onChange,disabled=false}:{checked:boolean;onChange:(checked:boolean)=>void;disabled?:boolean}){
 const{theme}=useTheme(),id=React.useId();
 return <div className="space-y-1.5">
  <label className={`flex items-start gap-3 cursor-pointer text-xs leading-[1.65] ${theme.textMuted}`}>
   <input data-usage-id="MarketingConsentControl.input.1" type="checkbox" aria-describedby={`${id}-terms`} checked={checked} disabled={disabled} onChange={event=>onChange(event.target.checked)} className="mt-1 h-4 w-4 shrink-0 rounded accent-[#c9a96e]"/>
   <span>Новостные и рекламные рассылки <span className="opacity-70">· необязательно</span></span>
  </label>
  <details className={`pl-7 text-[11px] leading-relaxed ${theme.textMuted}`}><summary data-usage-id="MarketingConsentControl.summary.2" className="cursor-pointer underline decoration-dotted underline-offset-2">Условия согласия</summary><p id={`${id}-terms`} className="pt-2">{EMAIL_MARKETING_TEXT}</p></details>
 </div>;
}
