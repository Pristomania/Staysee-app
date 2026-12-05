# Conversation-local safety judge — draft, disabled

This feature is not a diagnosis, probability of harm, account restriction, or a
replacement for K3's existing response rules. It records an unresolved part of
one conversation, relying on the person's own words.

## Runtime boundary

`STAYSEE_CONVERSATION_SAFETY_MODE=preflight` is the only enabling value. Unset,
`off`, `1`, and all other values disable it. Disabled chat requests make no new
database/model calls and use the original `complete_chat_turn` saver.

The draft uses schema-constrained DeepSeek V4 Pro at temperature0 through a fixed Cloud.ru endpoint before each
tracked chat reply. There is no foreign fallback or retry. This adds a paid call
and latency to ordinary messages too. It is an evaluated prototype, not an
approved production cost increase. The production key was not changed; personal
account credentials are exclusively used by explicit synthetic test scripts.

The judge has a closed JSON contract with evidence IDs from the current chat's
user messages. Current clear self-report is sufficient unless the available
context contradicts it. Future appointments, silence, a topic change, and elapsed
time cannot clear the state. An explicit refusal to answer retains the state
without another question. Bad JSON, timeout and `unknown` preserve the prior
state and do not block conversation. On an initial failure K3 behaves as before;
the draft cannot guarantee that every first signal is persisted.

The first acute response and one later clarification are separate. The later
clarification consumes the persisted guard. After that the continuation prompt
does not automatically repeat the question. A fresh immediate threat still has
priority under K3. This is guidance to a generative model, not a guarantee of its
wording. There is no lexical trigger or question-removal postprocessor.

## Storage, ownership, deletion, export

Migration `183` is a draft and has not been applied to production. Recheck its
number and current main before any release. The service-only loader verifies
the active conversation's owner. Its input contains the most recent40 messages
and, if still available, the original same-chat signal outside that window. No
shared memory/profile or previous conversation supplies the status.

The new saver wraps the existing atomic pair saver. The normal reply/status path commits together, binding `@current` to the actual saved user message. A revision CAS rolls back the pair on a conflict, followed by one fresh evaluation and idempotent retry. A latest-user-message fence rejects older decisions; cancellation and retries do
not mutate status. If optional metadata cannot be saved, an owner/deletion-guarded wrapper saves the ready reply through the original idempotent saver, leaving metadata unchanged. It does not regenerate an answer, reserve another message or refund quota. Only a failed/unconfirmed pair save remains an error. Old and untracked chat routes retain the old saver. Table
access is revoked for client and service roles; narrowly scoped definer RPCs
grant server writes and authenticated own-data exports.

Per the owner's decision: clearing memory leaves this service record intact;
deleting the conversation or all account data deletes it by FK cascade. There is
no automatic time-based "safe" transition. No raw text, diagnosis or risk score
is duplicated in the state table. Export includes metadata in memory JSON and an explanation in memory PDF/conversation TXT. Export uses the pre-existing export_my_conversation(uuid) signature. The old SQL returns NULL for a null ID; migration183 adds an explicit versioned capability envelope for that ID and scoped metadata for ordinary IDs. This supports frontend/functions before or after the migration, even while generation is off. RPC/cache/network errors still fail rather than masquerade as an older schema; do not roll back the export SQL body while keeping populated safety tables. Human-readable files use Russian descriptions; raw identifiers/revisions remain in JSON. Turning the generation flag off does not hide
previously saved records from export.

## Before a separate release

1. Review the treatment of this sensitive service metadata and the documents
   with qualified legal/privacy review; the user's storage choice is recorded,
   but is not a substitute for that review.
2. Obtain the planned review by someone experienced in crisis assistance of
   the fabricated dialogue results. Model samples are not clinical validation.
3. Pass full-schema local PostgreSQL/PostgREST CI, including
   `tests/db/conversationSafety.dbtest.ts`, then test the complete app's actual
   context serialization, memory preferences, re-entry and cancellation.
4. Rebase against current main, coordinate migration numbers and active work,
   review costs/latency and rollout scope, and seek separate activation approval.
   Do not include production secrets or personal keys in the build.

Rollback: turn the new flag off; ordinary chat returns to the old saver. Keep
the table/RPCs for existing exports until an explicit data-handling decision.
Do not roll back unrelated code, delete records, or treat a cleared deployment
flag as evidence of a person's current condition.

## Reproducible checks

Offline contract/runtime/transport tests are in the shared `*.cases.test.ts`
suite; SQL transactional tests use an isolated PGlite database and the actual
migration127 saver; the real PostgREST test is in `tests/db`.

Paid synthetic scripts require `--run` and exclusive budget lock. Both scripts
share a400RUB journal, reserve a worst-case amount before each request and use
double the observed catalog rates as a margin. Unknown usage keeps its full
reservation. They never write the application database, switch the production
key, perform payments or retry a failed call automatically. See the accompanying
05December report for rejected candidates and observed failures, not just passes.


## Private benchmark configuration (no new paid run authorized)

Further paid requests require renewed owner approval. Do not treat --run as
financial authorization. The scripts have no default SSH host or credential
location. Configure these variables privately outside the repository:

- STAYSEE_SAFETY_TEST_SSH_TARGET
- STAYSEE_SAFETY_TEST_SSH_IDENTITY_FILE
- STAYSEE_SAFETY_TEST_SSH_KNOWN_HOSTS_FILE
- STAYSEE_SAFETY_TEST_REMOTE_ENV_FILE
- STAYSEE_SAFETY_TEST_REMOTE_RUNTIME_CONTAINER
- STAYSEE_SAFETY_TEST_REMOTE_OTHER_KEY_GLOB

Missing/invalid configuration fails before dispatch/reserving test spend.
The continuation-only experiment additionally requires --seed-results PATH to
an explicitly supplied fabricated-results file; no timestamped seed is assumed.
Private configuration contains locations, not the API secret. The remote helper
checks root-only permissions and compares the selected key to runtime/other
configured keys; the operator must confirm its personal-account provenance.

Usage rows already distinguish measurements through error_code: NULL for
measured judge usage, safety_usage_estimated for a response without counters,
safety_usage_unknown for a dispatched request with unknown outcome. They have
call_kind=conversation_safety_judge and cost_category=technical. The cost value
for the last two is a conservative upper estimate, not proof of provider debit.
Operator reports must group these separately; the existing aggregate cost can
still include them as a conservative cap. The account/message quota is not
charged from that estimated dollar value.
