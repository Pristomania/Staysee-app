import {readFileSync,existsSync} from 'node:fs';
import {recurringDatabase} from './recurring-billing-test-db.mjs';
export {uid,other,scalar,asUser} from './recurring-billing-test-db.mjs';
import {rpc as ownerRpc} from './recurring-billing-test-db.mjs';
// Mutation fixtures simulate the Auth-verified edge boundary; separate tests
// assert ordinary clients cannot invoke either internal or service wrappers.
export async function rpc(db,name,args=[],user='11111111-1111-4111-8111-111111111111'){
 if(name==='claim_referral_invitation')return (await db.query('select claim_referral_from_api($1,$2) as value',[user,args[0]])).rows[0].value;
 if(name==='set_my_renewal_bonus'){const values=[user,...args];return (await db.query('select set_referral_bonus_from_api('+values.map((_,i)=>'$'+(i+1)).join(',')+') as value',values)).rows[0].value;}
 return ownerRpc(db,name,args,user);
}
export async function referralDatabase(database){
 const db=await recurringDatabase(database);
 await db.exec('CREATE TABLE admin_users(user_id uuid PRIMARY KEY); CREATE TABLE admin_audit_log(admin_id uuid,action text,target_user_id uuid,details jsonb);');
 await db.exec(readFileSync(new URL('../../supabase/migrations/20261204170000_163_manual_billing_refunds.sql',import.meta.url),'utf8'));
 const file=new URL('../../supabase/migrations/20261204210000_166_referral_bonuses.sql',import.meta.url);
 if(existsSync(file))await db.exec(readFileSync(file,'utf8'));
 const checkout=new URL('../../supabase/migrations/20261204211000_167_referral_checkout.sql',import.meta.url);
 if(existsSync(checkout))await db.exec(readFileSync(checkout,'utf8'));
 const renewal=new URL('../../supabase/migrations/20261204212000_168_referral_renewal.sql',import.meta.url);
 if(existsSync(renewal))await db.exec(readFileSync(renewal,'utf8'));
 const admin=new URL('../../supabase/migrations/20261204213000_169_referral_admin.sql',import.meta.url);
 if(existsSync(admin))await db.exec(readFileSync(admin,'utf8'));
 const corrections=new URL('../../supabase/migrations/20261204230000_171_referral_refund_corrections.sql',import.meta.url);
 if(existsSync(corrections))await db.exec(readFileSync(corrections,'utf8'));
 const lapse=new URL('../../supabase/migrations/20261204235000_172_referral_first_order_lapse.sql',import.meta.url);
 if(existsSync(lapse))await db.exec(readFileSync(lapse,'utf8'));
 return db;
}
export async function referralQuote(db,product='basic',use=false,user='11111111-1111-4111-8111-111111111111'){
 return (await db.query('select quote_referral_checkout($1,$2,false,$3) as value',[user,product,use])).rows[0].value;
}
export async function referralBuy(db,quote,key='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',user='11111111-1111-4111-8111-111111111111'){
 const terms=(await db.query('select * from billing_terms_versions limit 1')).rows[0];
 const price=(await db.query('select * from billing_product_prices where product_id=$1',[quote.productId])).rows[0];
 const consent=['basic','premium'].includes(quote.productId)?(await db.query('select billing_recurring_consent($1,$2) as value',[price.amount_kopecks,price.label])).rows[0].value:'';
 return (await db.query('select create_referral_billing_checkout($1,$2,$3,$4,false,$5,$6,$7,$8,$9) as value',[user,quote.productId,key,'StaySee_AI',terms.offer_hash,consent,terms.fiscal_text,quote.id,quote.bonusDiscountKopecks>0])).rows[0].value;
}
export async function selectRenewalBonus(db,id,enabled,amount,user='11111111-1111-4111-8111-111111111111'){
 const state=await rpc(db,'get_my_referral_renewal',[id],user);
 // Root-only historical fixture: new ordinary clients cannot select the old guaranteed policy.
 if(enabled)return (await db.query('select referral_set_bonus_legacy($1,$2,$3,$4,$5,$6) as value',[id,enabled,amount,state.priceKopecks,state.nextChargeAt,state.priceRevision])).rows[0].value;
 return rpc(db,'set_my_renewal_bonus',[id,enabled,amount,state.priceKopecks,state.nextChargeAt,state.priceRevision],user);
}
