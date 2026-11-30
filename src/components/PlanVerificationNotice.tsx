import {LoadingNotice} from './LoadingNotice';

/** Initial verification only; a quiet refresh of a verified plan never mounts this screen. */
export function PlanVerificationNotice({failed,onRetry}:{failed:boolean;onRetry:()=>void}){
 return <LoadingNotice fullscreen failed={failed} onRetry={onRetry}/>;
}
