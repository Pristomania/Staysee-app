import * as React from 'react';
import {useTheme} from '../../context/ThemeContext';
/**
 * The regular price shown beside a discounted one. The line through it is gold on every card. The plain browser strike-through takes the colour of the
 * text, which was white on the cards of the extra packs (owner's report of 05.12.2026), so the line is drawn by hand as on the subscription card.
 */
export function StruckPrice({children}:{children:React.ReactNode}){
 const {theme}=useTheme();
 return <s data-regular-price className={`relative inline-block text-lg ${theme.textPrimary}`} style={{opacity:0.8,textDecoration:'none'}}>{children}<svg aria-hidden="true" viewBox="0 0 100 24" preserveAspectRatio="none" style={{position:'absolute',inset:0,width:'100%',height:'100%',overflow:'visible',pointerEvents:'none'}}><path d="M 1 21 L 99 3" fill="none" stroke="#c9a96e" strokeWidth="2.2" strokeLinecap="round"/></svg></s>;
}
