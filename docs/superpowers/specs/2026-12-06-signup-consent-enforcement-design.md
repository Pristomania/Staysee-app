# Public signup consent enforcement

Owner approved autonomous checking/fixing on6December2026; Claude Code in VSCode owns CI Linux migration/repository access. Do not edit workflows/package/test runner or interfere with deployments.

## Boundary and chosen approach

Public email account creation currently crosses the private CAPTCHA gateway for /signup, creating /otp and legacy /magiclink. All other Auth providers are disabled. Enforce the existing three proofs there: terms, pd_processing, age_18. Each proof must match the published version/hash, not just a plausible string. Missing/malformed/stale proof fails before Auth insertion. Keep password/refresh/recovery/verification and OTP create_user:false unchanged. Marketing is optional; no UI checkbox/baner/legal prose changes.

Prefer this public creation boundary over an unconditional Auth INSERT gate: trusted administrative creation of synthetic/service users is a different workflow and must not invent human consent. A new BEFORE-user hook would add an unnecessary network dependency. Private Auth must remain unexposed; enabling another provider/route requires revisiting this boundary.

Generate a small gateway policy module alongside existing legal metadata from the same Markdown; verify age proof agrees with existing client constant. Mount it read-only beside gateway.mjs. Legal releases must deploy the generated gateway policy before releasing clients that use new proof versions. Missing/invalid policy closes creation, not ordinary login.

Harden database journal for supplied consents: require all three well-formed proofs and record transactionally, without swallowing write errors. Trusted admin-created accounts with no consents metadata remain allowed and get no fabricated records. Server gateway handles canonical publication matching for public users; private administrative metadata is not evidence that a human ticked the UI. No historical consent rewriting, no account resets, no mail or real signup tests.

## Safety and verification

Reject case aliases of data, arrays, partial/false proofs, unknown versions/hashes; preserve unrelated metadata/referral attribution. Test public endpoints with local fake CAPTCHA/provider and real in-memory journal. Test journal failure rolls back insertion and ordinary admin no-proof case stays unrecorded. Verify generated policy/client proofs agree. One independent review, full suites/CI; schema→gateway/policy→client-friendly error only. Preserve current single-email gate and all payment settings. Coordinate using fresh main and deployed hashes/locks; refuse drift rather than overwrite another agent.
