#!/usr/bin/env bash
set -euo pipefail

# Run through fnm exec --using=26 so all build subprocesses share the controlled runtime.
root=/docker/daily-and-weekly-reports
repo_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
source_dir="$repo_dir/src/Platform.Web"
compose=(docker compose --env-file "$root/.env" -f "$root/compose.yml")

exec 9>"$root/.deploy.lock"
flock -x 9

build_dir=$(mktemp -d "$root/image.XXXXXX")
trap 'rm -rf -- "$build_dir"' EXIT
cp -- "$source_dir/Dockerfile" "$build_dir/Dockerfile"

cd "$source_dir"
# Debug publishing is required while the ImageSharp build license is unavailable.
PATH=/user/dotnet:$PATH npm exec --yes --package=pnpm@12.26.0 -- \
  dotnet publish Platform.Web.csproj -c Debug -m:1 -o "$build_dir/publish/linux/amd64"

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
for path in / /customers /reports /admin/users; do
  curl --noproxy '*' --fail --silent --show-error --max-time 10 -o /dev/null "http://192.168.111.133:8081$path"
done
