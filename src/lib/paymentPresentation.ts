import type {PlanId} from './plans';
export type TariffSection = PlanId | 'pack100' | 'voice60';
/** Keep visual and keyboard order identical; upgrades precede extras. */
export function tariffSectionOrder(tier:PlanId,loaded:boolean):TariffSection[]{
 return loaded&&tier!=='free'?['premium','basic','pack100','voice60','free']:['free','basic','premium','pack100','voice60'];
}
/** An applied grant needs no recheck; an unfulfilled payment still does. */
export function canCheckPayment(status:string|undefined):boolean{return status!=='applied';}
