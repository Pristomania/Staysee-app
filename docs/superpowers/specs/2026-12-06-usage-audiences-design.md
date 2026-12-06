# Audiences in usage statistics

Approved in conversation: default totals concern signed-in users, excluding technical/test accounts; guests and technical activity remain separately inspectable. Keep approximate unique accounts and tariff/resource statistics. Authentication is not proof of a human; do not promise bot detection.

## Approach

Filter the existing trusted aggregate dimensions, not collection. Deleting guest/test events would lose useful diagnostics; browser fingerprinting or a new CAPTCHA would expand scope and still not prove humanity. The owner accepted separate populations; the builder selects a single audience dropdown: users (default), guests, technical, all. Server-derived `technical` and `tier=visitor` decide membership, never a client checkbox. Unknown tariff on authenticated/server resource events remains in users, not silently discarded.

Apply the audience before every SQL grouping, including previous periods, tariff totals, timeline and HLL union. CSV retains the selected audience. Existing v1 is unchanged; old v2 `include_technical=true` and explicit visitor tariff remain usable, while omitted audience defaults to users. New UI uses audience, not two ambiguous switches.

No new personal data, labels/accounts changes, deletion, cookies, notices, legal revisions, payment/model calls or registration change. Existing technical cost-class labels identify known tests; unknown automated signed-in accounts cannot be retrospectively identified from anonymous aggregates. Do not claim they are all humans. Historical aggregates are preserved and filtered by their recorded classification.

Deliver with isolated branch, tests first, bounded SQL migration (187, recheck freshness), complete safe functions deployment, matching client, CI/review and read-only production report checks. Do not stop or reset collection/key/timestamps.
