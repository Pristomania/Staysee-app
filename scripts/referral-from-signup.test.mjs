// Migration 176: the invitation code given at registration links the new account to the inviter at once, on any device.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {referralDatabase,other,rpc,scalar} from './lib/referral-test-db.mjs';

const friend = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const second = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
// The test base keeps only the id of a user; the real table also has the metadata column.
async function setup() {
  const db = await referralDatabase();
  await db.exec("update referral_settings set enabled=true; ALTER TABLE auth.users ADD COLUMN IF NOT EXISTS raw_user_meta_data jsonb NOT NULL DEFAULT '{}'::jsonb");
  await db.exec(readFileSync(new URL('../supabase/migrations/20261205040000_176_referral_from_signup.sql', import.meta.url), 'utf8'));
  const code = (await rpc(db, 'get_my_referral_wallet', [], other)).code;
  assert.match(code, /^[a-f0-9]{32}$/);
  return {db, code};
}
const register = (db, id, metadata) => db.query('insert into auth.users(id, raw_user_meta_data) values ($1, $2::jsonb)', [id, JSON.stringify(metadata)]);
const link = async (db, id) => (await db.query('select to_jsonb(l) as value from referral_links l where user_id=$1', [id])).rows[0]?.value ?? null;
const metadata = (db, id) => scalar(db, 'select raw_user_meta_data as value from auth.users where id=$1', [id]);
// What the person has afterwards: profile and plan rows, like the real sign-up makes.
const settle = (db, id) => db.exec(`insert into profiles(id) values ('${id}'); insert into user_usage_tiers(user_id) values ('${id}')`);

test('a code given at registration links the new account to the inviter, and the friend then has the welcome discount', async () => {
  const {db, code} = await setup();
  try {
    await register(db, friend, {referral_code: code});
    await settle(db, friend);
    assert.equal((await link(db, friend)).inviter_id, other);
    assert.equal((await rpc(db, 'get_my_referral_wallet', [], friend)).welcomeEligible, true);
    assert.equal((await rpc(db, 'get_my_referral_wallet', [], other)).invitationCount, 1);
  } finally { await db.close(); }
});

test('it is the same link as the one the wallet used to make by hand', async () => {
  const {db, code} = await setup();
  try {
    await register(db, friend, {referral_code: code});
    await register(db, second, {});
    await settle(db, second);
    await rpc(db, 'claim_referral_invitation', [code], second);
    const strip = (row) => { const {user_id, created_at, ...rest} = row; return rest; };
    assert.deepEqual(strip(await link(db, friend)), strip(await link(db, second)));
  } finally { await db.close(); }
});

test('the code is taken out of the metadata, the rest of the metadata stays', async () => {
  const {db, code} = await setup();
  try {
    await register(db, friend, {consents: {terms: {version: '1.17'}}, referral_code: code});
    assert.deepEqual(await metadata(db, friend), {consents: {terms: {version: '1.17'}}});
    await register(db, second, {referral_code: 'not a code'});
    assert.deepEqual(await metadata(db, second), {}, 'a wrong code does not stay in the metadata either');
  } finally { await db.close(); }
});

test('a registration without a code, or with a wrong one, simply goes through without an inviter', async () => {
  const {db, code} = await setup();
  try {
    const wrong = [undefined, '', 'abc', code.toUpperCase(), code + 'a', code.slice(1), 5, true, ['x'], {code}, "x'; drop table referral_links; --",
      'f'.repeat(32) /* a well-formed code nobody owns */];
    let n = 0;
    for (const value of wrong) {
      const id = `eeeeeeee-eeee-4eee-8eee-${String(++n).padStart(12, '0')}`;
      await register(db, id, value === undefined ? {} : {referral_code: value});
      assert.equal(await link(db, id), null, `no link for ${JSON.stringify(value)}`);
    }
    assert.equal(await scalar(db, 'select count(*)::int as value from referral_links'), 0);
  } finally { await db.close(); }
});

test('while the program is off, nothing is linked and the registration is unaffected', async () => {
  const {db, code} = await setup();
  try {
    await db.exec('update referral_settings set enabled=false');
    await register(db, friend, {referral_code: code});
    assert.equal(await link(db, friend), null);
    assert.deepEqual(await metadata(db, friend), {});
  } finally { await db.close(); }
});

test('an inviter who is suspended or whose room is being deleted does not link anybody', async () => {
  const {db, code} = await setup();
  try {
    await db.query('update user_usage_tiers set is_suspended=true where user_id=$1', [other]);
    await register(db, friend, {referral_code: code});
    assert.equal(await link(db, friend), null, 'suspended');
    await db.query('update user_usage_tiers set is_suspended=false where user_id=$1', [other]);
    await db.query('update profiles set room_deletion_requested_at=now() where id=$1', [other]);
    await register(db, second, {referral_code: code});
    assert.equal(await link(db, second), null, 'room being deleted');
  } finally { await db.close(); }
});

test('whatever goes wrong inside the link must never stop a registration', async () => {
  const {db, code} = await setup();
  try {
    await db.exec('ALTER TABLE referral_links ADD CONSTRAINT never_allowed CHECK (false) NOT VALID');
    await register(db, friend, {referral_code: code});
    assert.equal(await scalar(db, 'select count(*)::int as value from auth.users where id=$1', [friend]), 1, 'the account exists');
    assert.equal(await link(db, friend), null);
  } finally { await db.close(); }
});

test('only the database itself runs the function; a signed-in person or a visitor cannot call it', async () => {
  const {db} = await setup();
  try {
    for (const role of ['anon', 'authenticated', 'public']) {
      assert.equal(await scalar(db, `select has_function_privilege('${role}', 'public.bind_referral_from_signup()', 'EXECUTE') as value`), false, role);
    }
    assert.equal(await scalar(db, "select count(*)::int as value from pg_trigger where tgname='on_auth_user_created_referral' and tgrelid='auth.users'::regclass and not tgisinternal"), 1);
  } finally { await db.close(); }
});
