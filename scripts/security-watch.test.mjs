// What the daily reading of the server's journals counts as worth telling the owner.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { findingsFrom, keyRemindersFrom, parseAccessLine, parseKeyTerms, parseSshLine } from './security-watch.mjs';

const NOW = Date.parse('2026-11-30T06:00:00Z');
const line = (ip, path, status, { method = 'POST', when = '30/Nov/2026:03:00:00 +0000' } = {}) =>
  `${ip} - - [${when}] "${method} ${path} HTTP/2.0" ${status} 10 "-" "agent"`;
const many = (count, make) => Array.from({ length: count }, (_, i) => make(i));
const quiet = { access: [], ssh: [], keysChanged: false, bigSpenders: 0, backupFresh: true, now: NOW, knownKeys: ['SHA256:mine'] };
const codes = (input) => findingsFrom({ ...quiet, ...input }).map((finding) => `${finding.code}:${finding.count}`);

describe('reading the journals', () => {
  it('reads a line of the web server and of the sign-in to the server', () => {
    assert.deepEqual(parseAccessLine(line('203.0.113.5', '/supabase/auth/v1/token?grant_type=password', 400)), {
      ip: '203.0.113.5', at: Date.parse('2026-11-30T03:00:00Z'), method: 'POST', path: '/supabase/auth/v1/token?grant_type=password', status: 400,
    });
    assert.equal(parseAccessLine('rubbish'), null);
    assert.deepEqual(parseSshLine('Nov 30 03:00:00 host sshd[1]: Accepted publickey for root from 203.0.113.5 port 1 ssh2: ED25519 SHA256:other'), { method: 'publickey', key: 'SHA256:other' });
    assert.deepEqual(parseSshLine('Nov 30 03:00:00 host sshd[1]: Accepted password for root from 203.0.113.5 port 1 ssh2'), { method: 'password', key: null });
    assert.equal(parseSshLine('Failed password for root'), null);
  });

  it('is silent on an ordinary day', () => {
    assert.deepEqual(codes({
      access: [line('203.0.113.5', '/supabase/auth/v1/token?grant_type=password', 200), line('203.0.113.5', '/supabase/functions/v1/staysee-chat', 200),
        line('52.1.1.1', '/supabase/functions/v1/memory-health-check', 200), ...many(5, () => line('203.0.113.9', '/supabase/auth/v1/token?grant_type=password', 400))],
      ssh: ['x sshd[1]: Accepted publickey for root from 1.1.1.1 port 1 ssh2: ED25519 SHA256:mine'],
    }), []);
  });

  it('counts password guessing from outside, not from the server itself and not older than a day', () => {
    const wrong = (ip, when) => many(25, () => line(ip, '/supabase/auth/v1/token?grant_type=password', 400, { when }));
    assert.deepEqual(codes({ access: wrong('203.0.113.5') }), ['password_tries:25']);
    assert.deepEqual(codes({ access: wrong('155.212.133.56') }), []);
    assert.deepEqual(codes({ access: wrong('203.0.113.5', '28/Nov/2026:03:00:00 +0000') }), []);
  });

  it('tells about any answered service call from outside', () => {
    assert.deepEqual(codes({ access: [line('203.0.113.5', '/supabase/rest/v1/rpc/admin_overview', 200), line('203.0.113.5', '/supabase/rest/v1/rpc/grant_message_pack', 204),
      line('203.0.113.5', '/supabase/rest/v1/rpc/set_user_plan', 403), line('203.0.113.5', '/supabase/functions/v1/backfill-conversation-summaries', 200)] }),
    ['admin_call:2', 'maintenance_call:1']);
  });

  it('tells when there is no fresh copy of the database', () => {
    assert.deepEqual(codes({ backupFresh: false }), ['backup:1']);
    // The copy outside the server (Yandex, 01.12.2026): told only when it is set up and did not leave.
    assert.deepEqual(codes({ offsiteFresh: false }), ['offsite_backup:1']);
    assert.deepEqual(codes({ offsiteFresh: true }), []);
  });

  it('tells about a flood, a strange sign-in to the server, changed keys and big spending', () => {
    assert.deepEqual(codes({
      access: many(300, () => line('203.0.113.5', '/supabase/rest/v1/x', 429)),
      ssh: ['x sshd[1]: Accepted publickey for root from 1.1.1.1 port 1 ssh2: ED25519 SHA256:other', 'x sshd[2]: Accepted password for root from 1.1.1.1 port 1 ssh2'],
      keysChanged: true, bigSpenders: 2,
    }), ['flood:300', 'ssh_login:2', 'keys_changed:1', 'spend:2']);
  });
});

describe('the terms of the keys', () => {
  const day = 24 * 60 * 60 * 1000;
  const terms = [{ key: 'cloudru', expires: '2026-12-26' }];
  const at = (iso) => Date.parse(iso);

  it('reads the list of terms, skips comments, unknown names and bad dates', () => {
    assert.deepEqual(parseKeyTerms('# keys\ncloudru 2026-12-26\n\nyandex 2027-03-01 # a note\nother 2027-01-01\ncloudru 26.12.2026\n'),
      [{ key: 'cloudru', expires: '2026-12-26' }, { key: 'yandex', expires: '2027-03-01' }]);
    assert.deepEqual(parseKeyTerms(''), []);
    assert.deepEqual(parseKeyTerms('postbox 2026-12-26 # temporary mail key\n'), [{ key: 'postbox', expires: '2026-12-26' }]);
  });

  it('is silent while the term is far away', () => {
    assert.deepEqual(keyRemindersFrom({ terms, state: {}, now: at('2026-11-01T06:00:00Z') }).reminders, []);
  });

  it('tells at 30, 14, 7, 3 and 1 day, once each, and remembers what was told', () => {
    let state = {};
    const told = [];
    for (let offset = 40; offset >= 0; offset -= 1) {
      const now = at('2026-12-26T00:00:00Z') - offset * day + 6 * 3600_000;
      const result = keyRemindersFrom({ terms, state, now });
      for (const reminder of result.reminders) told.push(reminder.days);
      state = result.nextState;
    }
    assert.deepEqual(told, [30, 14, 7, 3, 1, 0]);
  });

  it('does not repeat the same reminder when the run is repeated, and catches up a missed day', () => {
    const now = at('2026-12-18T06:00:00Z');
    const first = keyRemindersFrom({ terms, state: {}, now });
    assert.deepEqual(first.reminders.map((r) => r.days), [8]);
    assert.deepEqual(keyRemindersFrom({ terms, state: first.nextState, now }).reminders, []);
    const later = keyRemindersFrom({ terms, state: first.nextState, now: at('2026-12-24T06:00:00Z') });
    assert.deepEqual(later.reminders.map((r) => r.days), [2]);
  });

  it('keeps telling every day after the term is over', () => {
    let state = {};
    for (const iso of ['2026-12-27T06:00:00Z', '2026-12-28T06:00:00Z', '2026-12-29T06:00:00Z']) {
      const result = keyRemindersFrom({ terms, state, now: at(iso) });
      assert.equal(result.reminders.length, 1, iso);
      state = result.nextState;
    }
    assert.deepEqual(keyRemindersFrom({ terms, state, now: at('2026-12-29T18:00:00Z') }).reminders.map((r) => r.days), [-3]);
  });

  it('starts again when the term is renewed (a new date for the key)', () => {
    const old = keyRemindersFrom({ terms, state: {}, now: at('2026-12-20T06:00:00Z') });
    assert.equal(old.reminders.length, 1);
    const renewed = keyRemindersFrom({ terms: [{ key: 'cloudru', expires: '2027-11-30' }], state: old.nextState, now: at('2027-11-01T06:00:00Z') });
    assert.deepEqual(renewed.reminders.map((r) => r.days), [29]);
  });
});
