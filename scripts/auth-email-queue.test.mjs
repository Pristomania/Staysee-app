// Real PostgreSQL (PGlite) checks of migration 175: slots, queue order, limits, retries, privacy of the queue.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';

const mail = (n) => JSON.stringify({to: `person${n}@example.invalid`, subject: `Subject ${n}`, text: `text ${n}`, html: `<p>${n}</p>`});
async function database() {
  const db = new PGlite();
  await db.exec(`DO $$ BEGIN
    CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN;
  EXCEPTION WHEN duplicate_object THEN NULL; END $$;`);
  await db.exec(readFileSync(new URL('../supabase/migrations/20261205030000_175_auth_email_queue.sql', import.meta.url), 'utf8'));
  return db;
}
const one = async (db, sql, args = []) => (await db.query(sql, args)).rows[0].v;
const trySend = (db, n = 1, hour = 3, day = 10) => one(db, 'select public.auth_email_try_send($1,$2,$3) as v', [n, hour, day]);
const enqueue = (db, n) => one(db, 'select public.auth_email_enqueue($1::jsonb) as v', [mail(n)]);
const claim = async (db, hour = 3, day = 10, max = 10) => (await db.query('select * from public.auth_email_claim($1,$2,$3)', [hour, day, max])).rows;
// Move every counted slot into the past, as if that much time had gone by.
const age = (db, interval) => db.exec(`update public.auth_email_ledger set sent_at = sent_at - interval '${interval}'; update public.auth_email_queue set created_at = created_at - interval '${interval}', next_attempt_at = next_attempt_at - interval '${interval}', claimed_until = claimed_until - interval '${interval}'`);

test('letters under the hourly limit go out at once and the limit then holds', async () => {
  const db = await database();
  assert.equal(await trySend(db), true);
  assert.equal(await trySend(db), true);
  assert.equal(await trySend(db), true);
  assert.equal(await trySend(db), false, 'the 4th letter within the hour has no slot');
  await age(db, '61 minutes');
  assert.equal(await trySend(db), true, 'a slot opens an hour after the first letter');
});

test('two letters of one request need two slots and are never split', async () => {
  const db = await database();
  assert.equal(await trySend(db, 2, 3), true);
  assert.equal(await trySend(db, 2, 3), false, 'only one slot is left, a pair is refused as a whole');
  assert.equal(await trySend(db, 1, 3), true, 'the one slot is still free for a single letter');
  await assert.rejects(trySend(db, 3), /auth_email_bad_arguments/);
  await assert.rejects(trySend(db, 0), /auth_email_bad_arguments/);
});

test('the daily limit holds even when the hourly one is free', async () => {
  const db = await database();
  for (let i = 0; i < 4; i++) { assert.equal(await trySend(db, 1, 10, 4), true); await age(db, '2 hours'); }
  assert.equal(await trySend(db, 1, 10, 4), false, '4 letters in the last 24 hours reach the day limit');
  await age(db, '23 hours');
  assert.equal(await trySend(db, 1, 10, 4), true, 'a day later slots are free again');
});

test('a waiting letter is sent in order once a slot opens, and no new letter overtakes it', async () => {
  const db = await database();
  for (let i = 0; i < 3; i++) await trySend(db);
  assert.equal(await trySend(db), false);
  await enqueue(db, 1);
  await enqueue(db, 2);
  assert.deepEqual(await claim(db), [], 'no slot yet, nothing is taken');
  await age(db, '30 minutes');
  assert.equal(await trySend(db), false, 'a young queue keeps new letters behind it even if a slot looked free');
  assert.deepEqual(await claim(db), [], 'the hourly slots are still used');
  await age(db, '31 minutes');
  const first = await claim(db);
  assert.equal(first.length, 2, 'both waiting letters fit now');
  assert.equal(JSON.parse(JSON.stringify(first[0].mail_json)).subject, 'Subject 1', 'the oldest goes first');
  assert.equal(JSON.parse(JSON.stringify(first[1].mail_json)).subject, 'Subject 2');
  assert.deepEqual(await claim(db), [], 'a taken letter is held and is not handed out twice');
});

test('while a young letter waits, a new letter queues behind it even when slots are free', async () => {
  const db = await database();
  await enqueue(db, 1);
  assert.equal(await one(db, 'select count(*)::int as v from public.auth_email_ledger'), 0, 'every slot is free');
  assert.equal(await trySend(db), false, 'the waiting letter goes first');
  assert.equal((await claim(db)).length, 1);
});

test('the claim never goes over the hourly limit and counts every taken letter', async () => {
  const db = await database();
  for (let i = 1; i <= 5; i++) await enqueue(db, i);
  const rows = await claim(db, 3, 10, 10);
  assert.equal(rows.length, 3);
  assert.equal(await one(db, 'select count(*)::int as v from public.auth_email_ledger'), 3);
  assert.equal(await trySend(db, 1, 3), false);
});

test('a sent letter is deleted; a failed one waits and is tried again, then given up after 8 tries', async () => {
  const db = await database();
  const id = await enqueue(db, 1);
  const [taken] = await claim(db, 100, 100);
  assert.equal(taken.queue_id, id);
  await db.query('select public.auth_email_done($1, false, $2)', [id, 'smtp_refused']);
  assert.equal((await claim(db, 100, 100)).length, 0, 'it waits 5 minutes after the first failure');
  assert.equal(await one(db, 'select last_error as v from public.auth_email_queue where id=$1', [id]), 'smtp_refused');
  await age(db, '6 minutes');
  assert.equal((await claim(db, 100, 100)).length, 1, 'tried again');
  await db.query('select public.auth_email_done($1, true)', [id]);
  assert.equal(await one(db, 'select count(*)::int as v from public.auth_email_queue'), 0, 'a sent letter keeps no address or link');

  const hopeless = await enqueue(db, 2);
  for (let i = 0; i < 8; i++) {
    const rows = await claim(db, 1000, 1000);
    assert.equal(rows.length, 1, `try ${i + 1}`);
    await db.query('select public.auth_email_done($1, false, $2)', [hopeless, 'smtp_refused']);
    await age(db, '31 minutes');
  }
  assert.equal((await claim(db, 1000, 1000)).length, 0);
  assert.equal(await one(db, 'select count(*)::int as v from public.auth_email_queue'), 0, 'after 8 failed tries the letter is gone');
});

test('a letter older than 24 hours is dropped (its link has expired) and a crashed claim is released after 5 minutes', async () => {
  const db = await database();
  await enqueue(db, 1);
  const [first] = await claim(db, 100, 100);
  assert.ok(first);
  assert.equal((await claim(db, 100, 100)).length, 0, 'still held');
  await age(db, '6 minutes');
  assert.equal((await claim(db, 100, 100)).length, 1, 'the hold ran out, the letter is handed out again');
  await age(db, '25 hours');
  assert.equal((await claim(db, 100, 100)).length, 0);
  assert.equal(await one(db, 'select count(*)::int as v from public.auth_email_queue'), 0);
});

test('if the queue is stuck for 3 hours, new letters go out directly again', async () => {
  const db = await database();
  for (let i = 0; i < 3; i++) await trySend(db);
  await enqueue(db, 1);
  assert.equal(await trySend(db), false);
  await age(db, '181 minutes');
  assert.equal(await trySend(db), true, 'nothing young waits, so a free slot is used');
});

test('the queue holds at most 500 letters', async () => {
  const db = await database();
  await db.exec(`insert into public.auth_email_queue(mail) select '{"to":"a@example.invalid","subject":"s","text":"t","html":"h"}'::jsonb from generate_series(1,500)`);
  await assert.rejects(enqueue(db, 1), /auth_email_queue_full/);
});

test('a letter without all four parts is refused by the table itself', async () => {
  const db = await database();
  await assert.rejects(db.query(`insert into public.auth_email_queue(mail) values ('{"to":"a@example.invalid"}')`));
});

test('the status shows counts and age only, and nobody but the service role can touch the queue', async () => {
  const db = await database();
  await enqueue(db, 1);
  const status = (await db.query('select * from public.auth_email_queue_status()')).rows[0];
  assert.deepEqual(Object.keys(status).sort(), ['oldest_minutes', 'sent_last_day', 'sent_last_hour', 'waiting']);
  assert.equal(status.waiting, 1);
  for (const fn of ['auth_email_try_send(integer,integer,integer)', 'auth_email_enqueue(jsonb)', 'auth_email_claim(integer,integer,integer)',
    'auth_email_done(uuid,boolean,text)', 'auth_email_queue_status()']) {
    for (const role of ['anon', 'authenticated', 'public']) {
      assert.equal(await one(db, `select has_function_privilege('${role}', 'public.${fn}', 'EXECUTE') as v`), false, `${role} must not run ${fn}`);
    }
    assert.equal(await one(db, `select has_function_privilege('service_role', 'public.${fn}', 'EXECUTE') as v`), true);
  }
  for (const table of ['auth_email_queue', 'auth_email_ledger']) {
    for (const role of ['anon', 'authenticated']) {
      assert.equal(await one(db, `select has_table_privilege('${role}', 'public.${table}', 'SELECT') as v`), false, `${role} must not read ${table}`);
    }
    assert.equal(await one(db, `select relrowsecurity as v from pg_class where oid = 'public.${table}'::regclass`), true);
  }
});
