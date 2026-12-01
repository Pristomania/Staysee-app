# StaySee SmartCaptcha gateway

React sends the public widget token with `options.captchaToken`; Supabase JS serializes it as `gotrue_meta_security.captcha_token`. Kong routes **all** Auth service targets through the private proxy. The proxy checks signup/recover/resend/otp/magiclink before forwarding, strips the used token and never logs bodies, passwords or keys. Yandex must answer `ok` with an allowed host; network failures fail closed. No Docker ports are exposed. Existing nginx rate limits remain in force.

Install only after frontend release. Upload gateway.mjs, compose.override.yml and install.sh to a root-owned release directory, then run `bash install.sh /absolute/release/directory`. The existing selfhost .env supplies only SMARTCAPTCHA_SERVER_KEY to the new container. Do not print .env, docker inspect environment or rendered compose config. The installer refuses an existing override, saves Kong's template and reloads gracefully; unrelated services are not recreated.

Rollback: copy the named `kong.yml.before-smartcaptcha-*` backup **in place** over kong.yml, then run the same entrypoint rendering/reload command from install.sh. This restores the previous unprotected Auth routing, so use only for an intentional rollback. Keep the override and proxy until a coordinated removal; never delete existing stack volumes.

Test: `node --test scripts/smartcaptcha-gateway.test.mjs`. Production negatives should return captcha_required/captcha_failed and never create accounts or send mail. A real valid token must be supplied by a human; token length is not proof of validity. Do not log the token.

Provider docs: https://yandex.cloud/ru/docs/smartcaptcha/concepts/validation and https://yandex.cloud/ru/docs/smartcaptcha/concepts/widget-methods.
