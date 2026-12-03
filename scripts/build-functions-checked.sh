#!/bin/sh
# All checks and the shared lock live in one implementation.
set -eu
SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
exec python3 "$SCRIPT_DIR/build-functions-safe.py" "$@"
