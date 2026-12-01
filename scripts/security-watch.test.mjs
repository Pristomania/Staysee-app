// What the daily reading of the server's journals counts as worth telling the owner.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { findingsFrom, parseAccessLine, parseSshLine } from './security-watch.mjs';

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
