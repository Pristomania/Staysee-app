// Real PostgreSQL (PGlite) checks of migration 175: slots, queue order, limits, retries, service notices, the delay hint, privacy.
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
// The limits live in one table; the tests set them the way the owner would.
const setLimits = (db, hour, day, notice = null) => db.query(
  'update public.auth_email_settings set hourly_limit=$1, daily_limit=$2, notice_hourly_limit=coalesce($3, notice_hourly_limit)', [hour, day, notice]);
const trySend = async (db, n = 1, hour = 3, day = 10) => { await setLimits(db, hour, day); return one(db, 'select public.auth_email_try_send($1) as v', [n]); };
const enqueue = (db, n, kind = 'signup') => one(db, 'select public.auth_email_enqueue($1::jsonb, $2) as v', [mail(n), kind]);
const claim = async (db, hour = 3, day = 10, max = 10) => { await setLimits(db, hour, day); return (await db.query('select * from public.auth_email_claim($1)', [max])).rows; };
const claimNotices = async (db, max = 5, perHour = 20) => { await setLimits(db, 3, 10, perHour); return (await db.query('select * from public.auth_email_claim_notices($1)', [max])).rows; };
const hint = (db) => one(db, 'select public.auth_email_delay_hint() as v');
const count = (db, table) => one(db, `select count(*)::int as v from public.${table}`);
// Move every counted slot into the past, as if that much time had gone by.
const age = (db, interval) => db.exec(`update public.auth_email_ledger set sent_at = sent_at - interval '${interval}';
  update public.auth_email_queue set created_at = created_at - interval '${interval}', next_attempt_at = next_attempt_at - interval '${interval}', claimed_until = claimed_until - interval '${interval}';
  update public.auth_email_notice set created_at = created_at - interval '${interval}', next_attempt_at = next_attempt_at - interval '${interval}', claimed_until = claimed_until - interval '${interval}'`);
// Slots counted "minutes ago", for the delay hint.
const slotsAgo = (db, ...minutes) => db.exec(`insert into public.auth_email_ledger(sent_at) values ${minutes.map((m) => `(clock_timestamp() - interval '${m} minutes')`).join(',')}`);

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

test('the limits are read from the one settings table, so the function and the server job cannot disagree', async () => {
  const db = await database();
  assert.deepEqual(await one(db, 'select row_to_json(s) as v from public.auth_email_settings s'),
    {id: true, hourly_limit: 30, daily_limit: 150, notice_hourly_limit: 20}, 'the defaults are 30 an hour, 150 a day, 20 notices an hour');
  await db.exec('update public.auth_email_settings set hourly_limit = 1, daily_limit = 5');
  assert.equal(await one(db, 'select public.auth_email_try_send(1) as v'), true);
  assert.equal(await one(db, 'select public.auth_email_try_send(1) as v'), false, 'a changed limit takes effect at once');
  await assert.rejects(db.exec('update public.auth_email_settings set hourly_limit = 0'));
  await assert.rejects(db.exec('insert into public.auth_email_settings(id) values (false)'), undefined, 'there is only one row of settings');
  await assert.rejects(db.exec('insert into public.auth_email_settings default values'), undefined, 'a second row is refused');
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
  assert.equal(await count(db, 'auth_email_ledger'), 0, 'every slot is free');
  assert.equal(await trySend(db), false, 'the waiting letter goes first');
  assert.equal((await claim(db)).length, 1);
});

test('the claim never goes over the hourly limit and counts every taken letter', async () => {
  const db = await database();
  for (let i = 1; i <= 5; i++) await enqueue(db, i);
  const rows = await claim(db, 3, 10, 10);
  assert.equal(rows.length, 3);
  assert.equal(await count(db, 'auth_email_ledger'), 3);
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
  assert.equal(await count(db, 'auth_email_queue'), 0, 'a sent letter keeps no address or link');
  assert.equal(await count(db, 'auth_email_notice'), 0, 'a letter that went out leaves no notice');

  const hopeless = await enqueue(db, 2);
  for (let i = 0; i < 8; i++) {
    const rows = await claim(db, 1000, 1000);
    assert.equal(rows.length, 1, `try ${i + 1}`);
    await db.query('select public.auth_email_done($1, false, $2)', [hopeless, 'smtp_refused']);
    await age(db, '31 minutes');
  }
  assert.equal((await claim(db, 1000, 1000)).length, 0);
  assert.equal(await count(db, 'auth_email_queue'), 0, 'after 8 failed tries the letter is gone');
  assert.equal(await count(db, 'auth_email_notice'), 1, 'and the person is owed a service notice');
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
  assert.equal(await count(db, 'auth_email_queue'), 0);
  assert.equal(await count(db, 'auth_email_notice'), 1);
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

// ---- service notices: "that letter did not go, please try again" ----

test('a sign-in letter that never went out leaves a notice with the address and the kind, and no link', async () => {
  const db = await database();
  await enqueue(db, 1, 'signup');
  await enqueue(db, 2, 'recovery');
  await enqueue(db, 3, 'magiclink');
  await enqueue(db, 4, 'email_change');
  await enqueue(db, 5, 'reauthentication');
  await age(db, '25 hours');
  assert.deepEqual(await claim(db, 100, 100), []);
  assert.equal(await count(db, 'auth_email_queue'), 0);
  const notices = (await db.query('select * from public.auth_email_notice order by address')).rows;
  assert.deepEqual(notices.map((n) => [n.address, n.kind]), [
    ['person1@example.invalid', 'signup'], ['person2@example.invalid', 'recovery'], ['person3@example.invalid', 'magiclink'],
    ['person4@example.invalid', 'email_change'], ['person5@example.invalid', 'reauthentication']]);
  assert.deepEqual(Object.keys(notices[0]).sort(), ['address', 'attempts', 'claimed_until', 'created_at', 'id', 'kind', 'next_attempt_at'],
    'a notice holds no subject, text or link');
});

test('security and room-deleted letters, and unknown kinds, never leave a notice; the same person gets one notice per kind', async () => {
  const db = await database();
  await enqueue(db, 1, 'security');
  await enqueue(db, 2, 'room_deleted');
  await enqueue(db, 3, 'something-else');
  assert.deepEqual((await db.query('select kind from public.auth_email_queue order by mail->>$1', ['to'])).rows.map((r) => r.kind), ['security', 'room_deleted', 'other']);
  await enqueue(db, 4, 'signup');
  await enqueue(db, 4, 'signup');
  await enqueue(db, 4, 'recovery');
  await age(db, '25 hours');
  await claim(db, 100, 100);
  assert.deepEqual((await db.query('select address, kind from public.auth_email_notice order by kind')).rows,
    [{address: 'person4@example.invalid', kind: 'recovery'}, {address: 'person4@example.invalid', kind: 'signup'}]);
  await enqueue(db, 4, 'signup');
  await age(db, '25 hours');
  await claim(db, 100, 100);
  assert.equal(await count(db, 'auth_email_notice'), 2, 'a notice that still waits is not doubled');
});

test('a letter on its last try is not given up while it is still being sent', async () => {
  const db = await database();
  const id = await enqueue(db, 1, 'signup');
  for (let i = 0; i < 7; i++) {
    assert.equal((await claim(db, 1000, 1000)).length, 1);
    await db.query('select public.auth_email_done($1, false, $2)', [id, 'smtp_network']);
    await age(db, '31 minutes');
  }
  assert.equal((await claim(db, 1000, 1000)).length, 1, 'the 8th and last try is handed out');
  assert.equal((await claim(db, 1000, 1000)).length, 0, 'while it is held, a second claim neither takes it nor drops it');
  assert.equal(await count(db, 'auth_email_queue'), 1);
  assert.equal(await count(db, 'auth_email_notice'), 0, 'no notice while the last try may still succeed');
  await db.query('select public.auth_email_done($1, true)', [id]);
  assert.equal(await count(db, 'auth_email_notice'), 0, 'it went out, so nobody is told it did not');
});

test('notices are sent in order, deleted once sent, tried again after a failure and given up after 3 tries', async () => {
  const db = await database();
  await enqueue(db, 1, 'signup');
  await enqueue(db, 2, 'recovery');
  await age(db, '25 hours');
  await claim(db, 100, 100);
  const taken = await claimNotices(db);
  assert.deepEqual(taken.map((n) => [n.address, n.kind]), [['person1@example.invalid', 'signup'], ['person2@example.invalid', 'recovery']]);
  assert.deepEqual(await claimNotices(db), [], 'a taken notice is held, not handed out twice');
  await db.query('select public.auth_email_notice_done($1, true)', [taken[0].notice_id]);
  assert.equal(await count(db, 'auth_email_notice'), 1, 'a sent notice no longer keeps the address');

  await db.query('select public.auth_email_notice_done($1, false)', [taken[1].notice_id]);
  assert.deepEqual(await claimNotices(db), [], 'a failed notice waits 10 minutes');
  for (let attempt = 2; attempt <= 3; attempt++) {
    await age(db, '31 minutes');
    const again = await claimNotices(db);
    assert.equal(again.length, 1, `try ${attempt}`);
    await db.query('select public.auth_email_notice_done($1, false)', [again[0].notice_id]);
  }
  await age(db, '61 minutes');
  assert.deepEqual(await claimNotices(db), []);
  assert.equal(await count(db, 'auth_email_notice'), 0, 'after 3 tries the notice is dropped for good: the person is told only once');
});

test('a notice that waits more than 24 hours is dropped, and notices have their own cap per hour', async () => {
  const db = await database();
  for (let i = 1; i <= 4; i++) await enqueue(db, i, 'signup');
  await age(db, '25 hours');
  await claim(db, 100, 100);
  assert.equal((await claimNotices(db, 5, 2)).length, 2, 'only 2 notices an hour were allowed');
  assert.equal((await claimNotices(db, 5, 2)).length, 0, 'the cap holds until the hour passes');
  assert.equal(await one(db, 'select count(*)::int as v from public.auth_email_ledger where is_notice'), 2, 'notices are counted in the same ledger');
  await age(db, '61 minutes');
  assert.equal((await claimNotices(db, 5, 2)).length, 2, 'the rest go out in the next hour');
  await enqueue(db, 9, 'signup');
  await age(db, '25 hours');
  await claim(db, 100, 100);
  await age(db, '25 hours');
  assert.deepEqual(await claimNotices(db), [], 'too old to be of use');
  assert.equal(await count(db, 'auth_email_notice'), 0);
});

// ---- the delay hint for the screen ----

test('the hint says 0 while nothing waits, and about when the last waiting letter goes out when something does', async () => {
  const db = await database();
  await setLimits(db, 3, 10);
  assert.equal(await hint(db), 0, 'nothing waits');
  await slotsAgo(db, 50, 30, 10);
  await enqueue(db, 1);
  assert.equal(await hint(db), 11, 'the oldest slot of the hour opens in 10 minutes (and the job needs a minute)');
  await enqueue(db, 2);
  assert.equal(await hint(db), 31, 'the second waiting letter waits for the second slot: 30 minutes');
  await enqueue(db, 3);
  assert.equal(await hint(db), 51, 'the third waits for the third: 50 minutes');
  await enqueue(db, 4);
  assert.equal(await hint(db), 121, 'more waiting than slots in an hour: the whole hour passes first, then the next hour');
});

test('the hint counts the daily limit too, and is never below 1 while a letter waits', async () => {
  const db = await database();
  await setLimits(db, 100, 4);
  await slotsAgo(db, 20 * 60, 10 * 60, 5 * 60, 60);
  await enqueue(db, 1);
  assert.equal(await hint(db), 4 * 60 + 1, 'the hour is free but the day is not: the oldest day slot opens in 4 hours');
  const fresh = await database();
  await enqueue(fresh, 1);
  assert.equal(await hint(fresh), 1, 'a free slot: the next minute');
  const exact = await database();
  await setLimits(exact, 3, 10);
  await slotsAgo(exact, 20, 10);
  await enqueue(exact, 1);
  assert.equal(await hint(exact), 1, 'one waiting letter and exactly one free slot: the next minute');
  await enqueue(exact, 2);
  assert.equal(await hint(exact), 41, 'the second waiting letter has no free slot: the slot of the 20 minutes old letter opens in 40');
});

test('a hint of an old queue is not shown for letters that are no longer alive', async () => {
  const db = await database();
  await enqueue(db, 1);
  await age(db, '25 hours');
  assert.equal(await hint(db), 0);
});

// ---- privacy and rights ----

test('the status shows counts and age only, and nobody but the service role can touch the queue', async () => {
  const db = await database();
  await enqueue(db, 1);
  const status = (await db.query('select * from public.auth_email_queue_status()')).rows[0];
  assert.deepEqual(Object.keys(status).sort(), ['notices_waiting', 'oldest_minutes', 'sent_last_day', 'sent_last_hour', 'waiting']);
  assert.equal(status.waiting, 1);
  const closed = ['auth_email_try_send(integer)', 'auth_email_enqueue(jsonb,text)', 'auth_email_claim(integer)', 'auth_email_done(uuid,boolean,text)',
    'auth_email_claim_notices(integer)', 'auth_email_notice_done(uuid,boolean)', 'auth_email_queue_status()',
    'auth_email_limits()', 'auth_email_eta(interval,integer,integer)'];
  for (const fn of closed) {
    for (const role of ['anon', 'authenticated', 'public']) {
      assert.equal(await one(db, `select has_function_privilege('${role}', 'public.${fn}', 'EXECUTE') as v`), false, `${role} must not run ${fn}`);
    }
    assert.equal(await one(db, `select has_function_privilege('service_role', 'public.${fn}', 'EXECUTE') as v`), !['auth_email_limits()', 'auth_email_eta(interval,integer,integer)'].includes(fn),
      `${fn}: only the job functions are for the service role, the inner helpers are for nobody`);
  }
  for (const table of ['auth_email_queue', 'auth_email_ledger', 'auth_email_notice', 'auth_email_settings']) {
    for (const role of ['anon', 'authenticated']) {
      assert.equal(await one(db, `select has_table_privilege('${role}', 'public.${table}', 'SELECT') as v`), false, `${role} must not read ${table}`);
    }
    assert.equal(await one(db, `select relrowsecurity as v from pg_class where oid = 'public.${table}'::regclass`), true);
  }
});

test('the browser may ask only for the delay hint, and it answers with a bare number', async () => {
  const db = await database();
  for (const role of ['anon', 'authenticated', 'service_role']) {
    assert.equal(await one(db, `select has_function_privilege('${role}', 'public.auth_email_delay_hint()', 'EXECUTE') as v`), true, role);
  }
  assert.equal(await one(db, `select has_function_privilege('public', 'public.auth_email_delay_hint()', 'EXECUTE') as v`), false);
  await enqueue(db, 1);
  const answer = (await db.query('select public.auth_email_delay_hint() as v')).rows[0];
  assert.equal(typeof answer.v, 'number', 'minutes only: no address, no count');
  await db.exec('set role anon');
  assert.equal(typeof (await one(db, 'select public.auth_email_delay_hint() as v')), 'number', 'it really runs for a visitor who is not signed in');
  await assert.rejects(db.query('select * from public.auth_email_queue'), /permission denied/);
  await assert.rejects(db.query('select public.auth_email_claim(10)'), /permission denied/);
});
