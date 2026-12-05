export type SafetyExportRow={conversationId:string;status:'normal'|'open';revision:number;signalMessageId:string|null;lastClarifyMessageId:string|null;lastAssessedMessageId:string|null;updatedAt:string};
export async function readSafetyExport(call:()=>PromiseLike<{data:unknown;error:unknown}>):Promise<SafetyExportRow[]>{
 const {data,error}=await call();
 if(error){
  throw Error('safety_export_unavailable');
 }
 if(!Array.isArray(data)||data.some(r=>!r||typeof r.conversationId!=='string'||!['normal','open'].includes(r.status)||!Number.isSafeInteger(r.revision)||r.revision<1||typeof r.updatedAt!=='string'||!Number.isFinite(Date.parse(r.updatedAt))||['signalMessageId','lastClarifyMessageId','lastAssessedMessageId'].some(k=>r[k]!==null&&typeof r[k]!=='string')))throw Error('safety_export_invalid');
 return data as SafetyExportRow[];
}
export function safetyExportLines(rows:SafetyExportRow[]):string[]{
 return ['Служебное состояние бесед — не медицинская оценка.',
  'open: прежний сигнал ещё не прояснён по словам человека; normal: открытого сигнала нет.',
  ...rows.flatMap(r=>['Беседа: '+r.conversationId,'Статус: '+r.status+'; версия: '+r.revision+'; обновлено: '+r.updatedAt,
   'Исходная реплика: '+(r.signalMessageId??'—'), 'Последнее уточнение: '+(r.lastClarifyMessageId??'—'),'Последняя оценённая реплика: '+(r.lastAssessedMessageId??'—')])];
}
