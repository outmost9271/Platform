#!/usr/bin/env bash
set -euo pipefail

# Independent test deployment only. Run in the controlled .node-version environment.
root=/docker/daily-and-weekly-reports
repo_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
source_dir="$repo_dir/src/Platform.Web"
compose=(docker compose --env-file "$root/.env" -f "$root/compose.yml")
export CONFIGURATION=Debug
export YIIXCRM_SMOKE_ENV_FILE=${YIIXCRM_SMOKE_ENV_FILE:-$root/smoke.env}

exec 9>"$root/.deploy.lock"
flock -x 9
cd "$source_dir/ClientApp"
bash "$repo_dir/scripts/with-toolchain.sh" pnpm install --frozen-lockfile
# Missing credentials fail before publishing or replacing the running application.
bash "$repo_dir/scripts/with-toolchain.sh" node scripts/deployment-smoke.ts --check-config
bash "$repo_dir/scripts/with-toolchain.sh" pnpm test:e2e:install
bash "$repo_dir/scripts/with-toolchain.sh" node scripts/deployment-smoke.ts --check-browser

build_dir=$(mktemp -d "$root/image.XXXXXX")
trap 'rm -rf -- "$build_dir"' EXIT
cp -- "$source_dir/Dockerfile" "$build_dir/Dockerfile"
cd "$repo_dir"
bash scripts/with-toolchain.sh dotnet publish src/Platform.Web/Platform.Web.csproj -c Debug -m:1 \
  -o "$build_dir/publish/linux/amd64"

APP_BUILD_CONTEXT="$build_dir" "${compose[@]}" build app
"${compose[@]}" up -d --no-build --no-recreate --wait db cache
if [[ ${RESET_SERVICE_TICKETS:-0} == 1 ]]; then
  # Only reset the ticket aggregate. Shared customer, contact and product-line catalogs are retained.
  "${compose[@]}" stop app
  "${compose[@]}" exec -T db psql -U yiixcrm -d yiixcrm -v ON_ERROR_STOP=1 \
    -c 'DROP TABLE IF EXISTS "ServiceTicketFollowUps", "FaultHandlingTickets", "ServiceTickets";'
fi
"${compose[@]}" up -d --no-build --no-deps --wait app
"${compose[@]}" ps
# Read-only browser/API smoke; errors propagate, never reset data or rewrite passwords.
bash scripts/verify.sh smoke --smoke-scope "${DEPLOY_SMOKE_SCOPE:-all}"
