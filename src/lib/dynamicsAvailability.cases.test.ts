import { hasAvailableDynamics, type DynamicsAvailabilityDeps } from './dynamicsAvailability';

const calls: string[] = [];
const deps: DynamicsAvailabilityDeps = {
  conversations: async()=>{calls.push('list');return ['a','b']},
  weekly: async(id)=>{calls.push(`week:${id}`);return id==='b'},
  monthly: async(id)=>{calls.push(`month:${id}`);return true},
};
if(await hasAvailableDynamics(deps,'user',false,false)) throw Error('Free must stay locked');
if(calls.length) throw Error('Free must not request paid data');
if(!await hasAvailableDynamics(deps,'user',true,false)) throw Error('Basic: second conversation is ready');
if(calls.some(x=>x.startsWith('month'))) throw Error('Basic must not read monthly status');
calls.length=0;
if(!await hasAvailableDynamics(deps,'user',true,true)) throw Error('Premium: month ready');
if(calls.join()!=='list,week:a,month:a') throw Error('Stop after first available review');
calls.length=0;
if(await hasAvailableDynamics(deps,'user',true,true,()=>false)) throw Error('Ignore stale account');
if(calls.join()!=='list') throw Error('No further reads after leaving screen');
if(await hasAvailableDynamics({...deps,weekly:async()=>false,monthly:async()=>false},'user',true,true)) throw Error('Cooldowns must hide bell');
calls.length=0;
if(await hasAvailableDynamics(deps,'user',true,false,()=>true,'a')) throw Error('Another conversation must not light the chat bell');
if(calls.join()!=='list,week:a') throw Error('Read only the current conversation');
calls.length=0;
if(await hasAvailableDynamics(deps,'user',true,true,()=>true,'locked')) throw Error('Unreadable conversation must not light the bell');
if(calls.join()!=='list') throw Error('Never request statuses for an unreadable conversation');
