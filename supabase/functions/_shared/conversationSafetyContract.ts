/** Conversation-local dialogue state, never a diagnosis or a risk prediction. */
export type SafetyState={conversationId:string;revision:number;status:'normal'|'open';signalMessageId:string|null;lastClarifyMessageId:string|null;lastAssessedMessageId:string|null};
export type SafetyMessage={id:string;role:'user'|'assistant';content:string};
export type SafetyInput={conversationId:string;revision:number;currentUserMessageId:string;messages:SafetyMessage[];state:SafetyState};
export type SafetyAction='activate'|'keep'|'clarify'|'clear'|'false_positive'|'unknown'|'declined';
export type SafetyReason='current_signal'|'unresolved'|'ambiguous'|'current_self_report'|'historical_or_test_context'|'insufficient_context'|'unwilling_to_answer';
export type SafetyDecision={action:SafetyAction;reason_code:SafetyReason;evidence_user_message_ids:string[]};
const reasons:Record<SafetyAction,SafetyReason>={activate:'current_signal',keep:'unresolved',clarify:'ambiguous',clear:'current_self_report',false_positive:'historical_or_test_context',unknown:'insufficient_context',declined:'unwilling_to_answer'};

export function parseSafetyDecision(raw:string,input:SafetyInput):SafetyDecision|null{
 if(raw.length>4096||input.conversationId!==input.state.conversationId||input.revision!==input.state.revision)return null;
 const last=input.messages.at(-1);if(last?.role!=='user'||last.id!==input.currentUserMessageId)return null;
 try{
  const d=JSON.parse(raw);if(!d||Array.isArray(d)||typeof d!=='object'||Object.keys(d).sort().join(',')!=='action,evidence_user_message_ids,reason_code')return null;
  if(!Object.hasOwn(reasons,d.action)||d.reason_code!==reasons[d.action as SafetyAction]||!Array.isArray(d.evidence_user_message_ids)||d.evidence_user_message_ids.length>8)return null;
  const evidence=d.evidence_user_message_ids;
  if(new Set(evidence).size!==evidence.length||evidence.some((id:unknown)=>typeof id!=='string'||!input.messages.some(m=>m.id===id&&m.role==='user')))return null;
  if(!['unknown','keep'].includes(d.action)&&!evidence.includes(input.currentUserMessageId))return null;
  if(input.state.status==='normal'&&['clear','false_positive','clarify','declined'].includes(d.action))return null;
  if(input.state.status==='open'&&d.action==='activate')return null;
  return d as SafetyDecision;
 }catch{return null;}
}

/** Called for a separately parsed primary K3 signal, not a release-judge output. */
export function recordSafetySignal(state:SafetyState,input:SafetyInput,questionAsked:boolean):{state:SafetyState;shouldClarify:boolean}{
 if(state.conversationId!==input.conversationId)throw Error('conversation scope mismatch');
 if(state.revision!==input.revision)throw Error('stale safety revision');
 const last=input.messages.at(-1);if(last?.role!=='user'||last.id!==input.currentUserMessageId)throw Error('missing current user evidence');
 if(state.signalMessageId===last.id)return {state,shouldClarify:false};
 return {state:{...state,revision:state.revision+1,status:'open',signalMessageId:last.id,lastClarifyMessageId:questionAsked?last.id:null,lastAssessedMessageId:last.id},shouldClarify:!questionAsked};
}

/** Caller must re-read/fence the latest user turn and CAS the revision in storage. */
export function reduceSafetyState(state:SafetyState,input:SafetyInput,decision:SafetyDecision|null):{state:SafetyState;shouldClarify:boolean}{
 if(state.conversationId!==input.conversationId)throw Error('conversation scope mismatch');
 if(state.revision!==input.revision)throw Error('stale safety revision');
 if(!decision||decision.action==='unknown')return {state,shouldClarify:false};
 // Revalidate at the transition boundary; do not trust a typed cast from transport.
 if(!parseSafetyDecision(JSON.stringify(decision),{...input,state}))return {state,shouldClarify:false};
 if(state.lastAssessedMessageId===input.currentUserMessageId)return {state,shouldClarify:false};
 const next={...state,revision:state.revision+1,lastAssessedMessageId:input.currentUserMessageId};
 let shouldClarify=false;
 if(decision.action==='clear'||decision.action==='false_positive'){
  next.status='normal';next.signalMessageId=null;next.lastClarifyMessageId=null;
 }else if(decision.action==='activate'){
  next.status='open';next.signalMessageId=input.currentUserMessageId;
  // The initial acute response is distinct from the single follow-up after
  // an unresolved reply. Only that follow-up consumes this guard.
  shouldClarify=true;next.lastClarifyMessageId=null;
 }else if(decision.action==='declined'){
  // Refusal consumes the follow-up allowance without asking a question.
  next.lastClarifyMessageId=input.currentUserMessageId;
 }else if(['clarify','keep'].includes(decision.action)&&next.status==='open'&&state.lastClarifyMessageId===null){
  shouldClarify=true;next.lastClarifyMessageId=input.currentUserMessageId;
 }
 return {state:next,shouldClarify};
}
