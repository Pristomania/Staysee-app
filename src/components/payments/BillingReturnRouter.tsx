import {useEffect,useRef,useState} from 'react';
import {useAuth} from '../../context/AuthContext';
import {useApp} from '../../context/AppContext';
import {shouldResumeBillingReturn} from '../../lib/billingAttempt';
import {billingStorage} from '../../lib/billingBrowser';
export function BillingReturnRouter(){
 const [search]=useState(()=>window.location.search),handled=useRef(false);
 const {user,loading,passwordRecoveryPending}=useAuth(),{replaceNavigation,currentScreen}=useApp();
 useEffect(()=>{
  if(handled.current||loading||!user||currentScreen==='reset-password')return;
  if(!shouldResumeBillingReturn(search,user.id,passwordRecoveryPending,billingStorage))return;
  handled.current=true;replaceNavigation('tariffs');
 },[user,loading,passwordRecoveryPending,currentScreen,search,replaceNavigation]);
 return null;
}
