#!/usr/bin/env bash
set -euo pipefail
repo_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
# Built-in Node modules only; this step never rebuilds or mutates the candidate.
exec node "$repo_dir/src/Platform.Web/ClientApp/scripts/publication.ts"
