# Safe self-hosted function builds

This tools-only package does not deploy the application, run Docker, change
environment variables, enable payments, or open registration. Owner-specific
installation receipts, credentials, connection details and internal reports
are intentionally not included.

## Layout

The installed project root contains:

```text
scripts/build-functions-safe.py
scripts/build-functions-checked.sh
supabase/functions/
deploy/supabase-selfhost/prepare-functions.mjs
deploy/supabase-selfhost/functions-main/
deploy/supabase-selfhost/functions-build/
```

Install the repository's `scripts/prepare-functions-safe.mjs` as
`deploy/supabase-selfhost/prepare-functions.mjs`. Both that legacy Node command
and the shell wrapper delegate to the same Python implementation and lock.
Do not restore the old delete-before-copy builder in a subsequent release.

Requirements: Linux, Python 3, Node.js for the compatibility entrypoint,
`flock`, and a filesystem supporting `renameat2(RENAME_EXCHANGE)`. There is
no destructive fallback when atomic directory exchange is unavailable.

## Checks and intentional builds

Validate completeness without copying or replacing the current tree:

```sh
sh scripts/build-functions-checked.sh --check
```

Exercise the full staging path while explicitly refusing any change:

```sh
node deploy/supabase-selfhost/prepare-functions.mjs --require-unchanged
```

For an intentional build of reviewed, changed source, omit
`--require-unchanged`. `--expected-runtime-sha HEX` can additionally pin the
previous tree; it does not by itself prohibit a different candidate.
Check the command's exit code directly rather than masking it with a pipe.
`PRODUCER` is accepted only with `--check`, not for a modifying build.

The builder validates mandatory routes, preserves the existing runtime file
set, rejects symlinks/special files, and checks literal local imports using a
lightweight tokenizer. It is not a Deno typechecker or a proof of computed
dynamic imports. Existing legacy TSX test assets remain preserved but their
frontend fixture imports are not treated as server dependencies.

A complete candidate is staged and verified before the existing directory
is exchanged. Source, router and runtime drift abort the operation. Stage
directories receive explicit worker-readable permissions, independent of
the calling process's umask. Unpublished candidates are removed only when
it is certain that no exchange was attempted; changed releases retain the
previous tree for rollback.

## Results and recovery

- `checked`: read-only validation succeeded.
- `unchanged`: candidate equals current runtime; no replacement, container
  recreation or retained duplicate tree is needed.
- `built`: the host directory was exchanged atomically. The JSON result
  identifies the receipt and previous tree.
- `exchange_outcome_unconfirmed` (exit 2): do not rerun or delete either
  tree. Compare both manifests against the durable prepared receipt to
  establish which version is at each path before deciding on recovery.

**Docker bind mounts:** an already-running container can continue reading
the old directory inode after a host directory exchange. A `built` result
is not a live-deployment claim. Container recreation, configuration guards,
health and route checks remain a separate explicit release step.

Locks serialize these entrypoints, not arbitrary manual root writes.
Source updates must not run concurrently with builds. First installation
requires quiescent legacy jobs; the guarded installer checks for active
legacy commands and refuses source/runtime/tool/configuration drift. Its
expected hashes are a release-specific safety contract, not a generic
blind reinstall mechanism. Review and update that contract for any new
installation baseline.

## Tests

```sh
python3 scripts/build-functions-safe.test.py
npm run test:offline
```

The Linux fixture suite uses temporary fictional trees and covers missing
payment files, copy/traversal/fsync failures, concurrent locks and drift,
special files, commented imports, private umask, unsupported exchange,
post-exchange receipt failure, both compatibility entrypoints and guarded
tools-only installation. No production credentials or network access are
required. The dedicated workflow does not request deployment secrets.

CI runs the builder fixtures on Linux and the existing application offline
suite on Windows. Some pre-existing memory CLI fixtures use hardcoded
Windows absolute paths and fail under Linux; this package does not change
those fixtures or claim cross-platform coverage of that separate tooling.
