type PollOptions={check:()=>Promise<void>;isVisible:()=>boolean;budget:{used:number};onExhausted:()=>void;schedule:(fn:()=>void,delay:number)=>unknown;cancel:(timer:unknown)=>void};
/** One timer or one running read, never both. The owner retains the budget across effects. */
export function createBillingPoller(options:PollOptions){
 let disposed=false,running=false,notified=false,timer:unknown=null;
 const clear=()=>{if(timer!==null){options.cancel(timer);timer=null;}};
 const schedule=()=>{
  clear();if(disposed||running||!options.isVisible())return;
  if(options.budget.used>=20){if(!notified){notified=true;options.onExhausted();}return;}
  notified=false;timer=options.schedule(()=>{timer=null;void tick();},2500);
 };
 const tick=async()=>{
  if(disposed||running||!options.isVisible())return;
  if(options.budget.used>=20){schedule();return;}
  running=true;options.budget.used++;
  try{await options.check();}catch{/* The controller exposes read errors; keep bounded recovery available. */}
  finally{running=false;schedule();}
 };
 return {start:schedule,visibilityChanged:schedule,dispose:()=>{disposed=true;clear();}};
}
