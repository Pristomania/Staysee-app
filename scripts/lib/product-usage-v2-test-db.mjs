import {PGlite} from '@electric-sql/pglite';
import {readFileSync,existsSync} from 'node:fs';
export const usageV2Migration = new URL('../../supabase/migrations/20261206030000_185_product_usage_v2.sql',import.meta.url);
export const uid='11111111-1111-4111-8111-111111111111', conv='22222222-2222-4222-8222-222222222222';
export async function usageDatabase(){
 const db=new PGlite();
 await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE SCHEMA auth;
 CREATE TABLE auth.users(id uuid PRIMARY KEY,created_at timestamptz DEFAULT now());
 CREATE TABLE public.user_usage_tiers(user_id uuid,tier text,access_source text,paid_access_until timestamptz);
 CREATE TABLE public.account_labels(key text,cost_class text); CREATE TABLE public.account_label_assignments(user_id uuid,label_key text);
 CREATE TABLE public.profiles(id uuid PRIMARY KEY); CREATE TABLE public.conversations(id uuid PRIMARY KEY,user_id uuid);
 CREATE TABLE public.messages(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),conversation_id uuid,sender text,client_message_id text);
 CREATE UNIQUE INDEX msg_once ON messages(conversation_id,client_message_id,sender);
 CREATE TABLE public.chat_turns(user_id uuid,request_id text,conversation_id uuid,state text DEFAULT 'answering',started_at timestamptz DEFAULT clock_timestamp(),PRIMARY KEY(user_id,request_id));
 CREATE TABLE public.billing_live_orders(id uuid PRIMARY KEY,user_id uuid,status text);
 CREATE TABLE public.ai_usage_logs(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),user_id uuid,call_kind text,audio_seconds numeric,created_at timestamptz DEFAULT clock_timestamp());
 CREATE FUNCTION public.record_voice_usage(uuid,uuid,text,text,numeric,numeric,integer) RETURNS jsonb LANGUAGE plpgsql AS $$BEGIN
 INSERT INTO public.ai_usage_logs(user_id,call_kind,audio_seconds) VALUES($1,$3,$6); RETURN '{}'::jsonb; END$$;`);
 await db.exec(readFileSync(new URL('../../supabase/migrations/20261130180000_128_product_usage.sql',import.meta.url),'utf8'));
 if(existsSync(usageV2Migration))await db.exec(readFileSync(usageV2Migration,'utf8'));
 const reportMigration=new URL('../../supabase/migrations/20261206040000_186_product_usage_report_v2.sql',import.meta.url);
 if(existsSync(reportMigration))await db.exec(readFileSync(reportMigration,'utf8'));
 const audienceMigration=new URL('../../supabase/migrations/20261206070000_187_product_usage_audiences.sql',import.meta.url);
 if(existsSync(audienceMigration))await db.exec(readFileSync(audienceMigration,'utf8'));
 await db.exec(`INSERT INTO auth.users(id) VALUES('${uid}'); INSERT INTO public.user_usage_tiers VALUES('${uid}','basic','purchase',now()+interval '30 days');
 INSERT INTO public.profiles(id) VALUES('${uid}'); INSERT INTO public.conversations VALUES('${conv}','${uid}');
 UPDATE product_usage_meta SET enabled=true;`);
 return db;
}
