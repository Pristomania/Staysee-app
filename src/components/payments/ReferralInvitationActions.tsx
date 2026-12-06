import {useEffect,useRef,useState} from 'react';
import {Share2,Link} from 'lucide-react';
import {useTheme} from '../../context/ThemeContext';
import {buildReferralInvitation,shareReferralInvitation} from '../../lib/referralSharing';
import {startUsageOperation} from '../../lib/productUsage/runtime';

export function ReferralInvitationActions({code}:{code:string}){
 const {theme}=useTheme();
 const [busy,setBusy]=useState(false),[fallback,setFallback]=useState(false),[notice,setNotice]=useState(''),[manualText,setManualText]=useState('');
 const pending=useRef(false),mounted=useRef(false);
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
 const copy=async(withText:boolean)=>{
  if(pending.current)return;pending.current=true;setBusy(true);setNotice('');
  const finish=startUsageOperation(withText?'referral.copy.invitation':'referral.copy.link');
  const invitation=buildReferralInvitation(code),text=withText?invitation.clipboardText:invitation.url;
  try{await navigator.clipboard.writeText(text);finish('success');if(mounted.current){setNotice(withText?'Приглашение скопировано.':'Ссылка скопирована.');setManualText('');}}
  catch{finish('error');if(mounted.current){setNotice('Буфер обмена недоступен. Скопируйте текст из поля ниже.');setManualText(text);}}
  finally{pending.current=false;if(mounted.current)setBusy(false);}
 };
 const share=async()=>{
  if(pending.current)return;pending.current=true;setBusy(true);setNotice('');setManualText('');
  const finish=startUsageOperation('referral.share');
  try{
   const result=await shareReferralInvitation(code,navigator);
   finish(result==='shared'?'success':result==='cancelled'?'cancelled':result==='failed'?'error':'blocked');
   if(!mounted.current)return;
   if(result==='shared')setNotice('Приглашение передано для отправки.');
   else if(result!=='cancelled'){setFallback(true);setNotice('Меню отправки недоступно. Можно скопировать приглашение с текстом.');}
  }catch{finish('error');}finally{pending.current=false;if(mounted.current)setBusy(false);}
 };
 const button=`inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border px-4 py-2 text-sm disabled:opacity-40 ${theme.btnBorder}`;
 return <div className="space-y-2">
  <div className="flex flex-wrap gap-2"><button data-usage-id="ReferralInvitationActions.button.1" className={button} disabled={busy} onClick={()=>void share()}><Share2 size={16} aria-hidden="true"/>Поделиться</button><button data-usage-id="ReferralInvitationActions.button.2" className={button} disabled={busy} onClick={()=>void copy(false)}><Link size={16} aria-hidden="true"/>Скопировать ссылку</button></div>
  {fallback&&<button data-usage-id="ReferralInvitationActions.button.3" className="min-h-11 text-sm underline disabled:opacity-40" disabled={busy} onClick={()=>void copy(true)}>Скопировать приглашение с текстом</button>}
  {notice&&<p role="status" className={`text-sm ${theme.textSecondary}`}>{notice}</p>}
  {manualText&&<label className="block text-sm">Текст для копирования<textarea readOnly value={manualText} onFocus={e=>e.currentTarget.select()} rows={5} className={`mt-2 block w-full min-w-0 rounded-xl border p-3 text-sm ${theme.inputBg} ${theme.inputBorder}`}/></label>}
 </div>;
}
