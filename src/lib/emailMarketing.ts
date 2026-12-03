import{EMAIL_MARKETING_META}from'../content/marketingConsent';
export type EmailMarketingState={enabled:boolean;updatedAt:string|null};
type Session={userId:string;token:string}|null;
type Options={userId:string;session:()=>Promise<Session>;request:(name:'get_my_email_marketing'|'set_my_email_marketing',args:Record<string,unknown>,token:string,signal:AbortSignal)=>Promise<unknown>;userAgent?:()=>string};
export function createEmailMarketingApi(options:Options){
 const perform=async(name:'get_my_email_marketing'|'set_my_email_marketing',args:Record<string,unknown>,signal:AbortSignal):Promise<EmailMarketingState>=>{
  signal.throwIfAborted();const before=await options.session();signal.throwIfAborted();if(!before||before.userId!==options.userId)throw Error('session_changed');
  const raw=await options.request(name,args,before.token,signal);signal.throwIfAborted();const after=await options.session();signal.throwIfAborted();if(!after||after.userId!==options.userId)throw Error('session_changed');
  if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('invalid_response');const value=raw as Record<string,unknown>;
  if(Object.keys(value).sort().join(',')!=='enabled,updatedAt'||typeof value.enabled!=='boolean'||!(value.updatedAt===null||typeof value.updatedAt==='string'&&Number.isFinite(Date.parse(value.updatedAt))))throw Error('invalid_response');
  return value as EmailMarketingState;
 };
 return {get:(signal:AbortSignal)=>perform('get_my_email_marketing',{},signal),set:async(enabled:boolean,signal:AbortSignal)=>{
  const result=await perform('set_my_email_marketing',{p_enabled:enabled,p_version:enabled?EMAIL_MARKETING_META.version:null,p_sha256:enabled?EMAIL_MARKETING_META.sha256:null,p_user_agent:(options.userAgent?.()??'').slice(0,300)},signal);
  if(result.enabled!==enabled)throw Error('change_not_confirmed');return result;
 }};
}
