// Real PostgreSQL checks in a NEW disposable database, never the shared local app database.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

test('new migration versions do not collide with the current main', () => {
  const remote = spawnSync('git', ['ls-tree', '-r', '--name-only', 'origin/main', 'supabase/migrations'], { encoding: 'utf8' });
  assert.equal(remote.status, 0);
  const names = new Set([...remote.stdout.trim().split(/\r?\n/).map(p => p.split('/').pop()), ...readdirSync('supabase/migrations')]);
  const versions = new Map();
  for (const name of names) if (/^\d{14}_/.test(name)) {
    const version = name.slice(0, 14); assert.ok(!versions.has(version), `${version}: ${versions.get(version)} / ${name}`); versions.set(version, name);
  }
});

test('usage migration, role isolation, deduplication and limiter in isolated PostgreSQL', { skip: process.env.RUN_USAGE_SQL_TESTS !== '1' }, async () => {
  const name = `codex_usage_${randomUUID().replaceAll('-', '')}`;
  const run = (sql, database = name) => spawnSync('docker', ['exec', '-i', 'supabase_db_staysee-audit-repo', 'psql', '-X', '-U', 'postgres', '-d', database, '-v', 'ON_ERROR_STOP=1', '-At'], { input: sql, encoding: 'utf8' });
  const create = run(`CREATE DATABASE ${name};`, 'postgres');
  assert.equal(create.status, 0, create.stderr);
  try {
    const setup = run(`CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid PRIMARY KEY,created_at timestamptz DEFAULT now());
      CREATE TABLE public.user_usage_tiers(user_id uuid,tier text,access_source text,paid_access_until timestamptz);
      CREATE TABLE public.account_labels(key text,cost_class text);
      CREATE TABLE public.account_label_assignments(user_id uuid,label_key text);
      CREATE TABLE public.profiles(id uuid PRIMARY KEY);
      CREATE TABLE public.conversations(id uuid PRIMARY KEY,user_id uuid);
      CREATE TABLE public.messages(id uuid PRIMARY KEY,conversation_id uuid,sender text);
      CREATE TABLE public.billing_live_orders(id uuid PRIMARY KEY,user_id uuid,status text);
      INSERT INTO auth.users(id) VALUES('99999999-9999-4999-8999-999999999999');
      INSERT INTO public.billing_live_orders VALUES('88888888-8888-4888-8888-888888888888','99999999-9999-4999-8999-999999999999','applied');
      ${readFileSync('supabase/migrations/' + readdirSync('supabase/migrations').find(n => n.endsWith('_product_usage.sql')), 'utf8')}
      UPDATE public.product_usage_meta SET enabled=true;
      INSERT INTO auth.users(id) VALUES('55555555-5555-4555-8555-555555555555');
      DO $$ BEGIN IF (SELECT last_received_at FROM public.product_usage_meta WHERE id) IS NULL THEN RAISE EXCEPTION 'business_event_missing_heartbeat'; END IF; END $$;
      DELETE FROM public.product_usage_daily WHERE action='server.registration';
      DELETE FROM auth.users WHERE id='55555555-5555-4555-8555-555555555555';`);
    assert.equal(setup.status, 0, setup.stderr);
    const checks = run(`
      DO $$ BEGIN
        IF has_table_privilege('anon','public.product_usage_daily','SELECT') OR has_table_privilege('authenticated','public.product_usage_daily','INSERT') THEN RAISE EXCEPTION 'exposed_table'; END IF;
        IF has_function_privilege('anon','public.admin_product_usage(date,date)','EXECUTE') OR has_function_privilege('authenticated','public.product_usage_context(uuid)','EXECUTE') THEN RAISE EXCEPTION 'exposed_rpc'; END IF;
        IF public.product_usage_merge('{"1":5,"2":2}','{"1":3,"3":7}') <> '{"1":5,"2":2,"3":7}'::jsonb THEN RAISE EXCEPTION 'bad_merge'; END IF;
      END $$;
      SET ROLE service_role;
      SELECT public.record_product_usage('11111111-1111-4111-8111-111111111111','fixture',1,'computer','visitor',true,'{"12":4}',
        '[{"screen":"welcome","action":"screen.view","outcome":"view"},{"screen":"welcome","action":"screen.view","outcome":"view"}]');
      SELECT public.record_product_usage('11111111-1111-4111-8111-111111111111','fixture',1,'computer','visitor',true,'{}',
        '[{"screen":"welcome","action":"screen.view","outcome":"view"}]');
      SELECT public.record_product_usage('22222222-2222-4222-8222-222222222222','fixture',1,'computer','visitor',true,'{}',
        '[{"screen":"welcome","action":"screen.view","outcome":"view"}]');
      SELECT amount,users FROM public.product_usage_daily;
      DO $$ BEGIN IF (SELECT amount FROM public.product_usage_rate WHERE key='global')<>1 THEN RAISE EXCEPTION 'denied_source_consumed_global_budget'; END IF; END $$;
      RESET ROLE;
      INSERT INTO auth.users(id) VALUES('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
      INSERT INTO public.user_usage_tiers VALUES('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','basic','purchase',now()-interval '1 day');
      DO $$ BEGIN IF public.product_usage_context('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')->>'tier'<>'free' THEN RAISE EXCEPTION 'expired_tier'; END IF; END $$;
      INSERT INTO public.profiles(id) VALUES('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
      INSERT INTO public.conversations VALUES('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
      INSERT INTO public.conversations VALUES('cccccccc-cccc-4ccc-8ccc-cccccccccccc','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
      INSERT INTO public.messages VALUES('dddddddd-dddd-4ddd-8ddd-dddddddddddd','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','user');
      INSERT INTO public.messages VALUES('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','user');
      INSERT INTO public.billing_live_orders(id,user_id,status) VALUES('ffffffff-ffff-4fff-8fff-ffffffffffff','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','pending');
      UPDATE public.billing_live_orders SET status='applied' WHERE id='ffffffff-ffff-4fff-8fff-ffffffffffff';
      UPDATE public.billing_live_orders SET user_id=NULL WHERE id='88888888-8888-4888-8888-888888888888';
      INSERT INTO public.profiles(id) VALUES('99999999-9999-4999-8999-999999999999');
      UPDATE public.billing_live_orders SET status='applied' WHERE id='ffffffff-ffff-4fff-8fff-ffffffffffff';
      DO $$ BEGIN
        IF (SELECT coalesce(sum(amount),0) FROM public.product_usage_daily WHERE action='server.first_conversation')<>1 THEN RAISE EXCEPTION 'first_conversation_duplicate_or_missing'; END IF;
        IF (SELECT coalesce(sum(amount),0) FROM public.product_usage_daily WHERE action='server.first_message')<>1 THEN RAISE EXCEPTION 'first_message_duplicate_or_missing'; END IF;
        IF (SELECT coalesce(sum(amount),0) FROM public.product_usage_daily WHERE action='server.payment')<>1 THEN RAISE EXCEPTION 'payment_duplicate_or_missing'; END IF;
        IF (SELECT coalesce(sum(amount),0) FROM public.product_usage_daily WHERE action='server.registration')<>1 THEN RAISE EXCEPTION 'profile_repair_is_not_registration'; END IF;
      END $$;
      INSERT INTO public.product_usage_daily(day,screen,action,outcome,tier,device,technical) VALUES(current_date-400,'welcome','screen.view','view','visitor','computer',true);
      SELECT public.cleanup_product_usage();
      SELECT count(*) FROM public.product_usage_daily WHERE day<current_date-365;
    `);
    assert.equal(checks.status, 0, checks.stderr);
    assert.match(checks.stdout, /t\nt\nf\n2\|\{"12": 4\}/);
    assert.match(checks.stdout.trim(), /0$/);
    const command = `SELECT public.record_product_usage('77777777-7777-4777-8777-777777777777','concurrent',120,'computer','visitor',true,'{}','[{"screen":"welcome","action":"screen.view","outcome":"view"}]');`;
    await Promise.all(Array.from({ length: 8 }, () => new Promise((resolve, reject) => {
      const child = spawn('docker', ['exec', '-i', 'supabase_db_staysee-audit-repo', 'psql', '-X', '-U', 'postgres', '-d', name, '-v', 'ON_ERROR_STOP=1', '-At']);
      let errors = ''; child.stderr.on('data', b => { errors += b; }); child.stdout.resume();
      child.on('error', reject); child.on('exit', code => code === 0 ? resolve(null) : reject(new Error(errors))); child.stdin.end(command);
    })));
    const exact = run(`SELECT amount FROM public.product_usage_daily WHERE screen='welcome' AND tier='visitor' AND technical;
      UPDATE public.product_usage_meta SET enabled=false;
      INSERT INTO public.product_usage_rate VALUES('expired',now()-interval '9 minutes 30 seconds',1);
      INSERT INTO public.product_usage_batches VALUES('66666666-6666-4666-8666-666666666666',now()-interval '1 second');
      SELECT public.cleanup_product_usage();
      SELECT count(*) FROM public.product_usage_rate WHERE key='expired';
      SELECT count(*) FROM public.product_usage_batches WHERE batch_id='66666666-6666-4666-8666-666666666666';`);
    assert.equal(exact.status, 0, exact.stderr);
    assert.match(exact.stdout, /^3\n/); // initial two events plus exactly one concurrent batch, NOT eight.
    assert.match(exact.stdout.trim(), /0\n0$/);
  } finally {
    const cleanup = run(`DROP DATABASE ${name};`, 'postgres');
    assert.equal(cleanup.status, 0, cleanup.stderr);
  }
});
