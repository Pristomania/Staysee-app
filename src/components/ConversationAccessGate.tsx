import {useEffect,useRef,useState,type ReactNode} from 'react';
import type {ConversationAccess} from '../lib/conversationAccess';
import {accessGateKey,accessGrants,forgetAccessYes,gateView,isAccessRemembered,rememberAccessYes,shouldApplyAccessResult} from '../lib/accessGate';
import {useTheme} from '../context/ThemeContext';
import {LoadingNotice} from './LoadingNotice';
export function ConversationAccessGate({identityKey,verified,planFailed=false,conversationId,requirePaid,readAccess,onInvalidate,onBack,onPlans,onRetryPlan,children}:{
 identityKey:string;verified:boolean;
 /** The plan snapshot could not be read: say so and offer a retry instead of "checking" for ever. */
 planFailed?:boolean;conversationId:string|null;requirePaid:boolean;
 readAccess:(id:string|null,signal:AbortSignal)=>Promise<ConversationAccess|null>;
 onInvalidate:()=>void;onBack:()=>void;onPlans:()=>void;
 /** Reads the plan snapshot again (the retry button while the plan is not verified). */
 onRetryPlan?:()=>void;children:ReactNode;
}){
 const {theme}=useTheme();
 const key=accessGateKey(identityKey,verified,conversationId,requirePaid);
 const currentKey=useRef(key);currentKey.current=key;
 const [state,setState]=useState<{key:string;access:ConversationAccess|null;error:boolean}|null>(null);
 const [retry,setRetry]=useState(0);
 useEffect(()=>{
  onInvalidate();
  if(!verified)return;
  // A "yes" heard a moment ago for this very question lets the screen open at once; this check still runs and can take it back.
  const hadRecentYes=isAccessRemembered(key);
  const abort=new AbortController();
  const timer=setTimeout(()=>abort.abort(),8000);
  let active=true;
  const settle=(access:ConversationAccess|null)=>{
   if(abort.signal.aborted&&access!==null)return;
   clearTimeout(timer);
   if(!(active&&currentKey.current===key))return;
   if(!shouldApplyAccessResult(access,hadRecentYes))return;
   if(accessGrants(access,conversationId,requirePaid))rememberAccessYes(key);else forgetAccessYes(key);
   setState({key,access,error:access===null});
  };
  void readAccess(conversationId,abort.signal).then(settle,()=>settle(null));
  const timeout=()=>settle(null);abort.signal.addEventListener('abort',timeout,{once:true});
  return()=>{active=false;clearTimeout(timer);abort.abort();};
 },[key,verified,conversationId,requirePaid,readAccess,onInvalidate,retry]);
 const current=state?.key===key?state:null;
 const view=gateView({current,remembered:isAccessRemembered(key),verified,planFailed,conversationId,requirePaid});
 if(view==='open')return <>{children}</>;
 const denied=view==='denied';
 const failed=view==='error';
 const retryCheck=()=>{
  if(!verified){onRetryPlan?.();return;}
  setState(null);setRetry(v=>v+1);
 };
 // Only ordinary loading is delayed; a locked room or failure is shown at once.
 if(!denied)return <LoadingNotice key={`${key}:${retry}`} fullscreen delayed={!failed} failed={failed} onRetry={retryCheck} onBack={onBack}/>;
 return <div className={`min-h-[100dvh] ${theme.bg} ${theme.textPrimary} flex items-center justify-center p-6`}><section className="max-w-sm space-y-4 text-center" aria-live="polite">
  <p>Ваши данные сохранены. Беседа будет доступна после оплаты.</p>
  <button type="button" className="underline block mx-auto p-2" onClick={onPlans}>Посмотреть тарифы</button>
  <button type="button" className="underline p-2" onClick={onBack}>К беседам</button>
 </section></div>;
}
