#!/usr/bin/env bash
# Local, offline contract checks. No image build, port binding or running stack required.
set -euo pipefail
cd "$(dirname -- "${BASH_SOURCE[0]}")/../.."
source scripts/test-deploy/ports.sh
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
mkdir "$tmp/Platform-a-test-63002" "$tmp/Platform-b-preview-63004"
[[ $(first_available_port "$tmp" </dev/null) == 63001 ]]
[[ $(printf '%s\n' 63001 63003 63001 | first_available_port "$tmp") == 63005 ]]
[[ $(printf '%s\n' 63001 63005 | first_available_port "$tmp") == 63003 ]]

# Wrong tree and preview targets must be rejected before invoking Docker or touching the deployment.
touch "$tmp/compose.yml" "$tmp/.env"
printf '/another/tree\n' > "$tmp/worktree"
if bash scripts/deploy.sh --env-dir "$tmp" 2>"$tmp/error"; then exit 1; fi
grep -q '跨工作树' "$tmp/error"
printf '%s\n' "$PWD" > "$tmp/worktree"
touch "$tmp/preview.yml"
if bash scripts/deploy.sh --env-dir "$tmp" 2>"$tmp/error"; then exit 1; fi
grep -q '实时工作台' "$tmp/error"
[[ ! -e $tmp/.deploy.lock ]]

export PLATFORM_WORKTREE=$PWD PLATFORM_LISTEN_HOST=192.0.2.1 PLATFORM_PREVIEW_CLIENT=192.0.2.2
export POSTGRES_USER=example POSTGRES_DB=example POSTGRES_PASSWORD=fixture PLATFORM_ADMIN_PASSWORD=fixture PLATFORM_XOR_KEY=fixture
export NODE_VERSION SDK_VERSION PLATFORM_INSTANCE_NAME PLATFORM_PROJECT_NAME PLATFORM_PORT
NODE_VERSION=$(<.node-version); SDK_VERSION=$(jq -er .sdk.version src/global.json)
for purpose in test preview; do
  files=(-f scripts/test-deploy/compose.yml)
  PLATFORM_PORT=63001
  if [[ $purpose == preview ]]; then
    files+=(-f scripts/test-deploy/preview.yml)
    PLATFORM_PORT=63002
  fi
  PLATFORM_INSTANCE_NAME="Platform-sample-$purpose-$PLATFORM_PORT"
  PLATFORM_PROJECT_NAME=${PLATFORM_INSTANCE_NAME,,}
  docker compose --env-file "$tmp/.env" "${files[@]}" config --format json |
    jq -e --arg name "$PLATFORM_INSTANCE_NAME" --arg port "$PLATFORM_PORT" --arg purpose "$purpose" '
      "192.168.133.1,192.168.133.233,192.0.2.1" as $clients |
      .name == ($name | ascii_downcase) and
      ([.services[].ports[]?] | length == 1 and .[0].host_ip == "192.0.2.1" and .[0].published == $port) and
      (.services.app.environment.PLATFORM_Identity__ApplicationCookieName == ("." + $name)) and
      ([.networks[], .volumes[]] | all(.name | startswith($name + "-"))) and
      if $purpose == "preview" then
        (.services | keys == ["app","cache","db","vite"]) and
        (.services.app.ports == null) and (.services.vite.ports[0].target == 63000) and
        (.services.vite.volumes | length == 1 and .[0].read_only and .[0].target == "/client/src") and
        (.services.vite.environment == {PREVIEW_CLIENT: "192.0.2.2", PLATFORM_TEST_CLIENTS: $clients}) and
        (.services.app.environment | has("PLATFORM_TEST_CLIENTS") | not) and
        .networks.data.internal and (.services.vite.networks | has("data") | not) and
        (.services.db.networks | keys == ["data"]) and (.services.cache.networks | keys == ["data"])
      else
        (.services | keys == ["app","cache","db"]) and .services.app.ports[0].target == 8080 and
        .services.app.environment.PLATFORM_TEST_CLIENTS == $clients
      end' >/dev/null
done
if bash scripts/branch-env.sh test seed 2>"$tmp/error"; then exit 1; fi
grep -q '用法' "$tmp/error"
docker compose --env-file "$tmp/.env" "${files[@]}" -f scripts/test-deploy/seed.yml config --format json |
  jq -e '.services.seed | .build.target == "seed" and .read_only and .ports == null and .volumes == null and
    (.networks | keys == ["data"]) and (.environment | keys == ["POSTGRES_DB", "POSTGRES_PASSWORD", "POSTGRES_USER"])' >/dev/null
echo '端口分配、工作树保护、两种入口白名单和工作台导入隔离检查通过。'
