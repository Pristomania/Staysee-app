import * as React from 'react';
import {useTheme} from '../context/ThemeContext';

/** Presentation only: never grants access or performs requests. */
export function LoadingNotice({failed=false,busy=false,fullscreen=false,delayed=false,errorHint,onRetry,onBack}:{
 failed?:boolean;busy?:boolean;fullscreen?:boolean;delayed?:boolean;errorHint?:string;
 onRetry?:()=>void;onBack?:()=>void;
}){
 const {theme}=useTheme();
 const [slow,setSlow]=React.useState(false);
 const [attempt,setAttempt]=React.useState(0);
 const retryPending=React.useRef(false);
 React.useEffect(()=>{
  setSlow(false);
  retryPending.current=busy;
  if(failed)return;
  const timer=window.setTimeout(()=>setSlow(true),8000);
  return()=>window.clearTimeout(timer);
 },[failed,busy,attempt]);
 const retry=()=>{
  if(busy||retryPending.current)return;
  retryPending.current=true;
  setSlow(false);
  setAttempt(value=>value+1);
  onRetry?.();
 };
 const action=`min-h-11 rounded-xl border px-4 py-2 text-sm ${theme.btnBg} ${theme.btnText} ${theme.btnBorder} ${theme.surfaceHover} disabled:opacity-50`;
 return <div className={`${fullscreen?'min-h-[100dvh] p-6':'py-8 px-4'} flex items-center justify-center ${theme.bg} ${theme.textPrimary}${delayed&&!failed?' gate-delayed':''}`}>
  <section className="max-w-sm space-y-4 text-center" role="status" aria-live="polite">
   {!failed&&<span aria-hidden="true" className={`inline-block h-6 w-6 rounded-full border-2 motion-safe:animate-spin ${theme.spinnerBorder} ${theme.spinnerTop}`}/>}
   <p className="text-sm leading-relaxed">{failed?'Не удалось загрузить. Проверьте соединение и попробуйте ещё раз.':'Загружаем…'}</p>
   {!failed&&slow&&<p className={`text-sm ${theme.textSecondary}`}>Загрузка занимает больше времени, чем обычно.</p>}
   {failed&&errorHint&&<p className={`text-sm ${theme.textSecondary}`}>{errorHint}</p>}
   {(failed||slow)&&onRetry&&<button data-usage-id="LoadingNotice.button.1" type="button" disabled={busy} className={action} onClick={retry}>Попробовать снова</button>}
   {onBack&&<button data-usage-id="LoadingNotice.button.2" type="button" className={`${action} block mx-auto`} onClick={onBack}>К беседам</button>}
  </section>
 </div>;
}
