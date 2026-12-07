#!/usr/bin/env bash
set -euo pipefail
umask 077
repo_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
client_dir="$repo_dir/src/Platform.Web/ClientApp"
artifact=${VERIFY_ARTIFACT_DIR:-$(mktemp -d "${TMPDIR:-/tmp}/yiixcrm-browser.XXXXXX")}
mkdir -p -- "$artifact"
artifact=$(cd -- "$artifact" && pwd)
context=$(mktemp -d "$artifact/browser.XXXXXX")
project="yiixcrm-verify-${BASHPID}-${RANDOM}"
image="yiixcrm/verification:$project"
printf '{"project":"%s","image":"%s"}\n' "$project" "$image" > "$artifact/browser-environment.json"
compose=(docker compose -p "$project" -f "$repo_dir/tests/e2e/compose.yml" -f "$context/ports.yml")
started=0
built=0
cleanup() {
  result=$?
  trap - EXIT INT TERM
  if [[ $started == 1 ]]; then
    "${compose[@]}" logs --no-color > "$artifact/browser-services.log" 2>&1 || true
    "${compose[@]}" down --timeout 3 --volumes --remove-orphans || result=1
  fi
  if [[ $built == 1 ]]; then docker image rm "$image" >/dev/null || result=1; fi
  rm -rf -- "$context"
  exit "$result"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
# Each run owns its image, containers and random loopback port; never reuse a deployment URL.
printf 'services:\n  app:\n    image: %s\n    ports: !override\n      - "127.0.0.1::8080"\n' "$image" > "$context/ports.yml"
export YIIXCRM_TEST_ADMIN_PASSWORD='LocalE2eOnly!926'
cp -- "$repo_dir/src/Platform.Web/Dockerfile" "$context/Dockerfile"
cd "$repo_dir"
dotnet publish src/Platform.Web/Platform.Web.csproj -c "${CONFIGURATION:-Debug}" -m:1 \
  -o "$context/publish/linux/amd64" --no-self-contained
docker build --build-arg INSTALL_SATORI=false -t "$image" "$context"
built=1
started=1
"${compose[@]}" up -d --wait --wait-timeout 120
binding=$("${compose[@]}" port app 8080)
port=${binding##*:}
[[ $port =~ ^[0-9]+$ ]] || { printf '浏览器测试端口解析失败\n' >&2; exit 1; }
export YIIXCRM_TEST_BASE_URL="http://127.0.0.1:$port"
printf '{"project":"%s","image":"%s","baseUrl":"%s"}\n' "$project" "$image" "$YIIXCRM_TEST_BASE_URL" > "$artifact/browser-environment.json"
cd "$client_dir"
pnpm test:e2e:install
pnpm test:e2e "$@" --forbid-only --output "$artifact/browser-results" --reporter=line
