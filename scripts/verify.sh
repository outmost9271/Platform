#!/usr/bin/env bash
set -euo pipefail
repo_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
# Plans are read-only and do not bootstrap packages or require Docker/.NET.
exec node "$repo_dir/src/Platform.Web/ClientApp/scripts/verify.ts" "$@"
