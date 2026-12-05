import type {PendingSafety} from './conversationSafetyRuntime.ts';
type Reply={data:unknown;error:unknown};
type Outcome={turn:'saved'|'cancelled'|'missing';safetyApplied?:boolean;stale?:boolean;staleReason?:string};
const sqlError=(e:unknown)=>e&&typeof e==='object'&&'code' in e&&typeof e.code==='string'&&/^[A-Z0-9]{5}$/.test(e.code);
const stale=(e:unknown)=>sqlError(e)&&'message' in (e as object)&&(e as {message:unknown}).message==='stale_safety_revision';
/** Retry only the idempotent saver, not generation or quota reservation. */
export async function saveSafetyTurn(initial:PendingSafety|null,save:(pending:PendingSafety|null)=>PromiseLike<Reply>,refresh:()=>Promise<{pending:PendingSafety|null}|null>,fallback?:()=>PromiseLike<Reply>):Promise<{ok:boolean;uncertain:boolean;outcome?:Outcome;degraded?:boolean}>{
 const degrade=async(uncertain:boolean)=>{
  if(!fallback)return {ok:false,uncertain};
  for(let n=0;n<2;n++){
   let reply:Reply;try{reply=await fallback();}catch{reply={data:null,error:{code:'transport'}};}
   if(!reply.error&&reply.data&&typeof reply.data==='object'&&'turn' in reply.data&&['saved','cancelled','missing'].includes(String(reply.data.turn)))return {ok:true,uncertain:false,outcome:reply.data as Outcome,degraded:true};
   if(sqlError(reply.error))return {ok:false,uncertain:false};
  }
  return {ok:false,uncertain:true};
 };
 let pending:PendingSafety|null=initial;let refreshed=false;
 for(let attempt=0;attempt<4;attempt++){
  let reply:Reply;try{reply=await save(pending);}catch{reply={data:null,error:{code:'transport'}};}
  if(reply.error){
   if(stale(reply.error)&&!refreshed){refreshed=true;let fresh;try{fresh=await refresh();}catch{fresh=null;}if(!fresh)return degrade(false);pending=fresh.pending;continue;}
   if(sqlError(reply.error)){
    if('message' in (reply.error as object)&&(reply.error as {message:unknown}).message==='conversation_unavailable')return {ok:false,uncertain:false};
    return degrade(false);
   }
  }else if(reply.data&&typeof reply.data==='object'&&'turn' in reply.data&&['saved','cancelled','missing'].includes(String(reply.data.turn))){
   return {ok:true,uncertain:false,outcome:reply.data as Outcome};
  }
  // An unknown transport/commit result gets only one identical retry.
  if(attempt>0)return degrade(true);
 }
 return degrade(true);
}
