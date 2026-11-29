// The web server's part of the brakes against programs (security check of 29.11.2026).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8').replace(/\r/g, '');
const locations = (config) =>
  [...config.matchAll(/^ {4}location ([^{]+?) \{\n([\s\S]*?)\n {4}\}/gm)].map((m) => ({ name: m[1], body: m[2] }));

for (const file of ['deploy/nginx/staysee.ru.conf', 'deploy/nginx/staysee.ru.no-http2.conf']) {
  describe(file, () => {
    const config = read(file);
    const proxied = locations(config).filter((location) => location.body.includes('proxy_pass'));

    it('passes on only the address the visitor really came from', () => {
      assert.equal(config.includes('$proxy_add_x_forwarded_for'), false, 'a visitor could write their own address');
      assert.equal(proxied.length, 5);
      for (const location of proxied) {
        assert.match(location.body, /proxy_set_header X-Forwarded-For \$remote_addr;/, location.name);
      }
    });

    it('slows down whoever asks too often, everywhere the database is behind', () => {
      for (const location of proxied) {
        assert.match(location.body, /limit_req zone=staysee_[a-z]+ burst=\d+ nodelay;/, location.name);
      }
      assert.match(config, /limit_req_status 429;/);
    });

    it('lets ten passwords a minute be tried from one address, however the address of the request is written', () => {
      assert.match(config, /limit_req_zone \$staysee_signin_key zone=staysee_signin:10m rate=10r\/m;/);
      assert.match(config, /map \$arg_grant_type \$staysee_signin_key \{\n\s+refresh_token "";\n\s+default\s+\$binary_remote_addr;\n\}/);
      const signin = proxied.find((location) => location.body.includes('zone=staysee_signin '));
      assert.equal(signin.name, '~ ^/supabase/auth/v1/token/*$');
      const rule = new RegExp(signin.name.slice(2));
      for (const path of ['/supabase/auth/v1/token', '/supabase/auth/v1/token/', '/supabase/auth/v1/token//']) {
        assert.ok(rule.test(path), path);
      }
    });

    it('tells the browser to come only by the protected connection and does not name its version', () => {
      assert.equal([...config.matchAll(/add_header Strict-Transport-Security "max-age=2592000" always;/g)].length, 2);
      assert.match(config, /server_tokens off;/);
    });
  });
}
