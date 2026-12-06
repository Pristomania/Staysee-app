export type SafetyExportRow={conversationId:string;conversationTitle?:string;status:'normal'|'open';revision:number;signalMessageId:string|null;lastClarifyMessageId:string|null;lastAssessedMessageId:string|null;updatedAt:string};
export function parseSafetyExportRows(data:unknown):SafetyExportRow[]|null{
 if(!Array.isArray(data)||data.some(r=>!r||typeof r.conversationId!=='string'||('conversationTitle' in r&&typeof r.conversationTitle!=='string')||!['normal','open'].includes(r.status)||!Number.isSafeInteger(r.revision)||r.revision<1||typeof r.updatedAt!=='string'||!Number.isFinite(Date.parse(r.updatedAt))||['signalMessageId','lastClarifyMessageId','lastAssessedMessageId'].some(k=>r[k]!==null&&typeof r[k]!=='string')))return null;
 return data as SafetyExportRow[];
}
/** Probe through the existing export RPC: old SQL returns null for a null ID.
 * Cache/network/function errors are never interpreted as an old schema. */
export async function readSafetyExport(call:()=>PromiseLike<{data:unknown;error:unknown}>):Promise<SafetyExportRow[]|undefined>{
 const {data,error}=await call();
 if(error){
  throw Error('safety_export_unavailable');
 }
 if(data===null)return undefined;
 if(!data||typeof data!=='object'||!('conversationSafetyVersion' in data)||data.conversationSafetyVersion!==1||!('conversationSafety' in data))throw Error('safety_export_invalid');
 const rows=parseSafetyExportRows(data.conversationSafety);if(!rows)throw Error('safety_export_invalid');return rows;
}
