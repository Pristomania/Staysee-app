/* eslint-disable react-refresh/only-export-components -- Local visual preview, no API or checkout. */
import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import {ThemeProvider,useTheme} from '../../src/context/ThemeContext';
import {SubscriptionCheckoutCard} from '../../src/components/payments/SubscriptionApprovalCards';
import '../../src/index.css';
function Preview(){
 const {theme,setTheme}=useTheme();
 const [plan,setPlan]=useState<'basic'|'premium'>('basic');
 return <main className={`min-h-[100dvh] px-4 py-6 ${theme.bg} ${theme.textPrimary}`}>
  <div style={{maxWidth:640,margin:'0 auto'}}>
   <p className={`mb-4 text-sm ${theme.textSecondary}`}>Предпросмотр · настоящая оплата выключена</p>
   <nav aria-label="Настройки предпросмотра" style={{display:'flex',flexWrap:'wrap',gap:16,marginBottom:24,fontSize:14}}>
    <button onClick={()=>setPlan('basic')}>Стэйси тебя помнит</button><button onClick={()=>setPlan('premium')}>Стэйси тебя знает</button>
    <button onClick={()=>setTheme('light')}>Светлая</button><button onClick={()=>setTheme('deep')}>Тёмная</button><button onClick={()=>setTheme('mist')}>Туман</button>
   </nav>
   <SubscriptionCheckoutCard planId={plan} paymentEnabled={false} onConfirm={async()=>{throw Error('preview_only');}}/>
  </div>
 </main>;
}
createRoot(document.getElementById('root')!).render(<ThemeProvider><Preview/></ThemeProvider>);
