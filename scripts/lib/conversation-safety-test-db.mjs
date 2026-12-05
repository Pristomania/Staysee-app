import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
export const uid='11111111-1111-4111-8111-111111111111',other='22222222-2222-4222-8222-222222222222',chat='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
export async function setup(){
 const db=new PGlite();try{await db.exec(`CREATE ROLE anon;CREATE ROLE authenticated;CREATE ROLE service_role;CREATE SCHEMA auth;
 CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 CREATE TABLE auth.users(id uuid PRIMARY KEY);CREATE TABLE profiles(id uuid PRIMARY KEY REFERENCES auth.users ON DELETE CASCADE,room_deletion_requested_at timestamptz);
 CREATE TABLE conversations(id uuid PRIMARY KEY,user_id uuid REFERENCES auth.users ON DELETE CASCADE,title text DEFAULT 'Synthetic conversation',is_active boolean DEFAULT true,last_message_at timestamptz,metadata jsonb DEFAULT '{}'::jsonb);
 CREATE TABLE messages(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),conversation_id uuid REFERENCES conversations ON DELETE CASCADE,sender text,content text,client_message_id text,created_at timestamptz DEFAULT clock_timestamp());
 CREATE UNIQUE INDEX msg_req ON messages(conversation_id,client_message_id,sender) WHERE client_message_id IS NOT NULL;
 CREATE TABLE chat_turns(user_id uuid,request_id text,conversation_id uuid REFERENCES conversations ON DELETE CASCADE,state text,finished_at timestamptz,from_pack boolean,pictures integer DEFAULT 0,file_request uuid,cancels integer DEFAULT 0,started_at timestamptz DEFAULT now(),PRIMARY KEY(user_id,request_id));
 INSERT INTO auth.users VALUES('${uid}'),('${other}');INSERT INTO profiles(id) SELECT id FROM auth.users;INSERT INTO conversations(id,user_id) VALUES('${chat}','${uid}');`);
 const source=readFileSync(new URL('../../supabase/migrations/20261130170000_127_chat_turns.sql',import.meta.url),'utf8');
 await db.exec(source.slice(source.indexOf('CREATE FUNCTION public.begin_chat_turn('),source.indexOf('-- What the turn has taken')));
 const complete=source.slice(source.indexOf('CREATE FUNCTION public.complete_chat_turn('),source.indexOf('CREATE FUNCTION public.fail_chat_turn('));await db.exec(complete);
 await db.exec(readFileSync(new URL('../../supabase/migrations/20261205200000_183_conversation_safety.sql',import.meta.url),'utf8'));return db;}catch(error){await db.close();throw error;}
}
export const value=async(db,sql,args=[])=>(await db.query(sql,args)).rows[0].value;
export const load=(db,owner=uid)=>value(db,'select load_conversation_safety_from_api($1,$2) as value',[owner,chat]);
export const nextState=(status,revision)=>({conversationId:chat,revision,status,signalMessageId:status==='open'?'@current':null,lastClarifyMessageId:status==='open'?'@current':null,lastAssessedMessageId:'@current'});
export async function complete(db,request,revision,status='open',cancelled=false){
 await db.query('insert into chat_turns(user_id,request_id,conversation_id,state) values($1,$2,$3,$4) on conflict do nothing',[uid,request,chat,cancelled?'cancelled':'answering']);
 return value(db,'select complete_chat_turn_with_safety($1,$2,$3,$4,clock_timestamp(),$5) as value',[uid,request,'synthetic user','synthetic reply',{conversationId:chat,expectedRevision:revision,state:nextState(status,revision+1)}]);
}
