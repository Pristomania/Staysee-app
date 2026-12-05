// Actual PostgreSQL schema in memory; no environment or production connections.
import {readFileSync,readdirSync,existsSync} from 'node:fs';
import {archiveDatabase,uid} from './archive-access-test-db.mjs';
import {PGlite} from '@electric-sql/pglite';
import {vector} from '@electric-sql/pglite-pgvector';
export {uid,other,asUser,rpc} from './archive-access-test-db.mjs';
const dir=new URL('../../supabase/migrations/',import.meta.url);
export async function recurringDatabase(database, applyNew=true) {
 const db=await archiveDatabase(database??new PGlite({extensions:{vector}}));
 await db.exec("ALTER TABLE auth.users ADD COLUMN email text; UPDATE auth.users SET email='fictional@example.invalid';");
 for(const name of readdirSync(dir).filter(n=>/_094_robokassa_test_orders|_115_|_117_|_135_|_150_/.test(n)).sort())
  await db.exec(readFileSync(new URL(name,dir),'utf8'));
 if(applyNew) {
  await db.exec(readFileSync(new URL('20261201130000_136_recurring_billing.sql',dir),'utf8'));
  // Only test data: production seed deliberately starts on 11 December.
  await db.exec("UPDATE billing_terms_versions SET effective_at=clock_timestamp()-interval '1 day'; UPDATE billing_live_settings SET create_enabled=true,recurring_enabled=true;");
  const renewalRecipient=new URL('20261205070000_181_billing_renewal_recipient.sql',dir);
  if(existsSync(renewalRecipient))await db.exec(readFileSync(renewalRecipient,'utf8'));
 }
 await db.query("UPDATE user_usage_tiers SET tier='free',access_source='manual',paid_access_until=NULL,unlimited_usage=false,period_requests_used=17 WHERE user_id=$1",[uid]);
 return db;
}
export const scalar=async(db,sql,args=[]) => (await db.query(sql,args)).rows[0].value;
