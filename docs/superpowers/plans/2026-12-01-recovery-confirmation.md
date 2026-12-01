# Recovery confirmation implementation plan

> Execute inline using superpowers:executing-plans.

**Goal:** Replace the confusing successful submission form with confirmation.
**Architecture:** Keep local success/deadline state in PasswordRecoveryScreen; unmount captcha on success and mount a fresh one only on explicit retry.
**Tech stack:** React, TypeScript, existing browser regression harness pattern.
**Spec:** ../specs/2026-12-01-recovery-confirmation-design.md

## Constraints and review focus
Never disclose account existence, send real test emails, weaken captcha, or overwrite unrelated work. Verify failures, pending duplicate submits, fresh token after retry, cooldown/background elapsed time, and back navigation.

## Task
- [ ] Add browser regression with controlled Supabase/captcha boundaries; observe failure against existing component.
- [ ] Implement confirmation, 60-second deadline, explicit retry, focus heading.
- [ ] Run browser regression, typecheck, lint, build and auth redirect test; review diff independently.
- [ ] Publish focused PR using existing release workflow; verify deploy and record outcome.
