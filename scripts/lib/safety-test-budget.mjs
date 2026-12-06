const positive=n=>Number.isFinite(n)&&n>0;
export class TestBudget {
 #cap;#spent=0;#pending=new Map();#next=0;
 constructor(capRub){if(!positive(capRub))throw Error('invalid budget cap');this.#cap=capRub;}
 get spentRub(){return this.#spent;}
 get remainingRub(){return this.#cap-this.#spent-[...this.#pending.values()].reduce((s,r)=>s+r.reserved,0);}
 reserve(q){
  if(!Number.isSafeInteger(q.inputTokenUpperBound)||q.inputTokenUpperBound<1||!Number.isSafeInteger(q.maxOutputTokens)||q.maxOutputTokens<1||!positive(q.inputRubPerMillion)||!positive(q.outputRubPerMillion))throw Error('invalid reservation');
  const reserved=(q.inputTokenUpperBound*q.inputRubPerMillion+q.maxOutputTokens*q.outputRubPerMillion)/1e6;
  if(reserved>this.remainingRub)throw Error('budget exhausted');
  const id=++this.#next;this.#pending.set(id,{...q,reserved});return id;
 }
 settle(id,usage){
  const q=this.#pending.get(id);if(!q)throw Error('already settled or unknown reservation');
  if(usage!==null&&(!Number.isSafeInteger(usage.promptTokens)||usage.promptTokens<0||usage.promptTokens>q.inputTokenUpperBound||!Number.isSafeInteger(usage.completionTokens)||usage.completionTokens<0||usage.completionTokens>q.maxOutputTokens))throw Error('usage outside reserved bounds');
  this.#spent+=usage===null?q.reserved:(usage.promptTokens*q.inputRubPerMillion+usage.completionTokens*q.outputRubPerMillion)/1e6;
  this.#pending.delete(id);
 }
}
