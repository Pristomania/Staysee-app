# SDD ledger — plan: docs/superpowers/plans/2026-12-01-recurring-approval.md

Branch `codex/robokassa-recurring-approval-20261201`; previous receipt preparation preserved, latest origin/main merged without conflicts. Other agents' source changes are inherited, not authored by this task.

Ruling: screenshots are explicitly prerelease and use fictional data — no backend subscription manager exists yet; cannot submit evidence implying otherwise — cost: Robokassa may require live working screens before final activation.

Ruling: local components only, no server implementation — current task is vendor approval preparation; server remains Claude's scope per TЗ — cost: no working cancellation/recurring scheduling is delivered by these screenshots.

Ruling: retain manual ledger because the bundled Bash sdd helper has already failed on this Windows environment — cost: manual progress tracking.

Pre-flight: canonical offer generation must precede screenshots so pinned offer links use the same new hash; existing first-generation screenshot baseline is only RED and will not be sent.

Task1: complete. An early unverified component draft was discarded; contract stubs and browser runner demonstrated RED (9 missing behaviors). Implemented against these tests. First GREEN18/18 at390/1280,3themes. The read-only browser link key mismatch (`offer` vs existing `terms`) was caught by typecheck and corrected. Harness overlay/status-selector failures were diagnosed as fixture issues, not product successes; rerun required.

Task2: complete. Canonical offer1.8 and generated artifacts are consistent. Independent review identified availability/effective-date ambiguity; actual applicable1.7 now linked from public1.8 preview, availability of paid features qualified, and app release explicitly blocked until effective date. Old public versions unchanged.

Final review: fresh read-only `/root/review_recurring_approval`, gpt-6.2-astra high; no Critical,3Important. One fix pass: additional voice price-change test RED on retained consent → GREEN after clearing on both add/remove; final browser20/20. Documents revised as above and regenerated. No second review.

Final: minor (deferred): `OFFER_META.effectiveDate` is a historical publication-date field — use documented actual effective date, never this field as release gate. Changing the generator contract deferred to a separate change.

Final: Ruling: typography in outgoing letter re-graded as Important for vendor-facing copy — pasted text must be legible and unambiguous; fixed as ordinary copy editing, no prose source-grep test — cost if wrong: avoidable extra copyediting, no product behavior change.

Final: Ruling: server history/withdrawal of consent, scheduling, banking, entitlement and fiscalization declined by reviewer remain outside preparation — no production caller/backend delivered — cost: final merchant activation needs follow-up, cannot claim successful recurring integration.

Final: Ruling: initial host-key verification through hosting abandoned explicitly by Nastya; pinned presented RSA key accepted, then root-password transmission separately approved after auto-review denial — actual independent key verification was not completed — cost: first-use host-identity risk accepted by owner, not represented as a proven hosting match.

Task3: prepared. Active shop + MerchantLogin `StaySee_AI` verified read-only in Robokassa; other StaySeeAI still activating, existing30Nov request processing. No settings/keys changed or passwords read there. Local letter/ZIP not sent.

Publication: 01Dec2026 02:11:44MSK, two offer files only;33non-target files protected on server,7public protected URLs unchanged; both new HTTP200 without redirects equal local SHA2565cb4d55b5f29e196d48bcb3dd3169ceb0226699a953f064eef67af6242860429. Old release preserved, atomic link switch, SSH closed. Real browser checks on public page390/1280 passed with working1.7link/no overflow.

Verification: offline3481/3481; browser20/20; lint0errors/18baselinewarnings; typecheck/build pass. Application not merged/deployed, payments disabled, no real payments/messages, no database writes. Published files and reports contain no credentials.

Task3: complete as preparation/public-offer publication only. Local ZIP prepared with letter,4prerelease screenshots, public-offer screenshot and pinned HTML. Working subscription integration/vendor approval remain explicitly unclaimed; prepared branch kept local with no push/merge/app release.
