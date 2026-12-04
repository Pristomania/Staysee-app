import type{BillingSession}from'./robokassaBillingWorker.ts';
import{billingNotificationText}from'./robokassaBillingMail.ts';
type CustomerMail={to:string;subject:string;text:string};
/** True means delivered OR safely suppressed; obsolete campaigns are not retried. */
export async function deliverCustomerBillingMail(row:Record<string,unknown>,session:BillingSession,send:(mail:CustomerMail)=>Promise<boolean>):Promise<boolean>{
 if(row.channel!=='customer_email'||typeof row.user_id!=='string')return false;
 const reminder=row.event==='checkout_reminder';
 if(reminder&&(typeof row.order_id!=='string'||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(row.order_id)))return false;
 const allowed=async()=>!reminder||(await session.query('SELECT public.billing_checkout_reminder_allowed($1) AS allowed',[row.order_id])).rows[0]?.allowed===true;
 if(!await allowed())return true;
 const email=(await session.query('SELECT email FROM auth.users WHERE id=$1',[row.user_id])).rows[0]?.email;
 if(typeof email!=='string'||!/^[^\s@<>,;"\r\n]{1,64}@[^\s@<>,;"\r\n]{1,190}\.[A-Za-z]{2,24}$/.test(email))return false;
 if(!await allowed())return true;
 const subject=reminder?'Ваша незавершённая покупка в StaySee':row.event==='price_change'?'Изменение цены подписки — StaySee AI':row.event==='renewal_failed'?'Подписка не продлилась — StaySee AI':'Скоро продление подписки — StaySee AI';
 return await send({to:email,subject,text:billingNotificationText(row)});
}
