// The conversation list and a conversation's messages are found by indexes (migration 151). Until 30.11.2026 the live
// database had none of them, so one preview of the list read every message of the database.
// A small isolated PostgreSQL, never reads env or connects anywhere.
// Run: node --test scripts/conversation-previews.dbtest.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const migration = new URL('../supabase/migrations/20261130230000_151_messages_by_conversation.sql', import.meta.url);
const me = '11111111-1111-4111-8111-111111111111';
const other = '22222222-2222-4222-8222-222222222222';
const open = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const locked = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const empty = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

test('151 adds the two indexes; the list shows the newest line of each readable conversation, to its owner only', async () => {
  const { PGlite } = await import(new URL('../tmp/robokassa-test/runtime/node_modules/@electric-sql/pglite/dist/index.js', import.meta.url).href);
  const db = new PGlite();
  try {
    // As much of the database as the migration touches. "Readable" stands in for the real rule: own and active.
    await db.exec(`
      CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE SCHEMA auth; GRANT USAGE ON SCHEMA auth TO authenticated;
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
      CREATE TABLE conversations(id uuid PRIMARY KEY, user_id uuid, is_active boolean);
      CREATE TABLE messages(id serial PRIMARY KEY, conversation_id uuid, content text, created_at timestamptz);
      CREATE TABLE message_embeddings(conversation_id uuid);
      CREATE FUNCTION conversation_allowed_for(u uuid, p uuid) RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path='' AS
        $$SELECT EXISTS(SELECT 1 FROM public.conversations c WHERE c.id=p AND c.user_id=u AND c.is_active)$$;
      CREATE POLICY archive_messages_access ON messages AS RESTRICTIVE TO authenticated USING (true) WITH CHECK (true);
      CREATE POLICY archive_embedding_read ON message_embeddings AS RESTRICTIVE FOR SELECT TO authenticated USING (true);
      CREATE FUNCTION can_read_my_conversation(p uuid) RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path='' AS
        $$SELECT EXISTS(SELECT 1 FROM public.conversations c WHERE c.id=p AND c.user_id=auth.uid() AND c.is_active)$$;
      INSERT INTO conversations VALUES('${open}','${me}',true),('${locked}','${me}',false),('${empty}','${me}',true);
      INSERT INTO messages(conversation_id,content,created_at) VALUES
        ('${open}','newest','2026-11-30'),('${open}','older','2026-01-01'),('${locked}','hidden','2026-11-30');
    `);
    const sql = readFileSync(migration, 'utf8');
    await db.exec(sql);
    await db.exec(sql); // may be applied twice

    const indexes = await db.query("SELECT indexdef FROM pg_indexes WHERE indexname IN ('idx_messages_conv_created','idx_conversations_user_active') ORDER BY indexname");
    assert.deepEqual(indexes.rows.map((row) => row.indexdef), [
      'CREATE INDEX idx_conversations_user_active ON public.conversations USING btree (user_id, is_active)',
      'CREATE INDEX idx_messages_conv_created ON public.messages USING btree (conversation_id, created_at)',
    ]);

    const previews = async (ids, user = me) => {
      await db.query("SELECT set_config('request.jwt.claim.sub',$1,false)", [user]);
      await db.exec('SET ROLE authenticated');
      try { return (await db.query('SELECT public.load_conversation_last_messages($1) AS value', [ids])).rows[0].value; }
      finally { await db.exec('RESET ROLE'); }
    };
    assert.deepEqual(await previews([open, open, locked, empty]), { [open]: 'newest' });
    assert.deepEqual(await previews([locked, empty]), {});
    assert.deepEqual(await previews([]), {});
    assert.deepEqual(await previews([open], other), {});
  } finally {
    await db.close();
  }
});
