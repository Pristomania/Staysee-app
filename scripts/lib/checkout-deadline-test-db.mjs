import{readFileSync,existsSync}from'node:fs';
import{referralDatabase}from'./referral-test-db.mjs';
export{referralBuy,referralQuote,uid,other,scalar}from'./referral-test-db.mjs';
export const deadlineMigration=new URL('../../supabase/migrations/20261205080000_182_checkout_deadline.sql',import.meta.url);
export async function checkoutDeadlineDatabase(apply=true){
 const db=await referralDatabase();
 await db.exec(`UPDATE referral_settings SET enabled=true;
 CREATE FUNCTION public.can_send_marketing_email(uuid) RETURNS boolean LANGUAGE sql AS $$SELECT false$$;`);
 await db.exec(readFileSync(new URL('../../supabase/migrations/20261205010000_173_checkout_recovery.sql',import.meta.url),'utf8'));
 if(apply&&existsSync(deadlineMigration))await db.exec(readFileSync(deadlineMigration,'utf8'));
 return db;
}
