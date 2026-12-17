#!/usr/bin/env bash
set -euo pipefail
repo_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
client_dir="$repo_dir/src/Platform.Web/ClientApp"
node "$repo_dir/scripts/lib/check-toolchain.ts" --node-only
manager=$(node -p 'JSON.parse(require("node:fs").readFileSync(process.argv[1], "utf8")).packageManager' "$client_dir/package.json")
if [[ -n ${DOTNET_ROOT:-} ]]; then
  export PATH="$DOTNET_ROOT:$PATH"
elif ! command -v dotnet >/dev/null && [[ -x /user/dotnet/dotnet ]]; then
  # Preserve the existing standalone test host; other machines use PATH or DOTNET_ROOT.
  export PATH="/user/dotnet:$PATH"
fi
if [[ $# == 0 ]]; then
  printf '%s\n' '用法：with-toolchain.sh <命令> [参数]' >&2
  exit 2
fi
if command -v pnpm >/dev/null && [[ $(pnpm --version) == "${manager#pnpm@}" ]]; then
  exec "$@"
fi
exec npm exec --yes --package="$manager" -- "$@"
