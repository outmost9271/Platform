#!/usr/bin/env bash
set -euo pipefail
umask 077
repo_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
: "${IMAGE:?Set IMAGE to an immutable repository digest or local image ID}"
: "${EXPECTED_REVISION:?Set EXPECTED_REVISION to the source commit}"
platform=${IMAGE_PLATFORM:-linux/amd64}
[[ $IMAGE =~ ^([^[:space:]]+@)?sha256:[a-f0-9]{64}$ ]] || { echo '镜像必须使用摘要或本地镜像ID。' >&2; exit 1; }
[[ $EXPECTED_REVISION =~ ^[a-f0-9]{40}$ ]] || exit 1
[[ $platform == linux/amd64 || $platform == linux/arm64 ]] || exit 1
artifact=${VERIFY_ARTIFACT_DIR:-$(mktemp -d "${TMPDIR:-/tmp}/platform-image.XXXXXX")}
mkdir -p -- "$artifact"
artifact=$(cd -- "$artifact" && pwd)
context=$(mktemp -d "$artifact/environment.XXXXXX")
project="platform-image-${BASHPID}-${RANDOM}"
compose=(docker compose -p "$project" -f "$repo_dir/tests/e2e/compose.yml" -f "$context/image.yml")
started=0
cleanup() {
  result=$?
  trap - EXIT INT TERM
  if [[ $started == 1 ]]; then
    "${compose[@]}" logs --no-color 2>&1 | node --input-type=module -e '
      import { readFileSync } from "node:fs";
      import { pathToFileURL } from "node:url";
      const { redactOutput } = await import(pathToFileURL(process.argv[2]).href);
      process.stdout.write(redactOutput(readFileSync(0, "utf8"), process.env));
    ' image-log "$repo_dir/src/Platform.Web/ClientApp/scripts/verify.ts" > "$artifact/image-services.log" || result=1
    "${compose[@]}" down --timeout 3 --volumes --remove-orphans || result=1
  fi
  rm -rf -- "$context"
  exit "$result"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
# Ignore deployment credentials and URLs, even if inherited from an interactive shell.
unset PLATFORM_SMOKE_ENV_FILE
export PLATFORM_TEST_ADMIN_USERNAME=xiaoshae
export PLATFORM_TEST_ADMIN_PASSWORD
PLATFORM_TEST_ADMIN_PASSWORD=$(node -e 'console.log(require("node:crypto").randomBytes(24).toString("hex") + "Aa1!")')
export SMOKE_BASE_URL=http://127.0.0.1
cd "$repo_dir/src/Platform.Web/ClientApp"
bash "$repo_dir/scripts/with-toolchain.sh" node scripts/deployment-smoke.ts --check-browser
if [[ $IMAGE == *@* ]]; then docker pull --platform "$platform" "$IMAGE"; fi
actual_platform=$(docker image inspect "$IMAGE" --format '{{.Os}}/{{.Architecture}}')
[[ $actual_platform == "$platform" ]] || { echo '镜像架构不匹配。' >&2; exit 1; }
revision=$(docker image inspect "$IMAGE" --format '{{index .Config.Labels "org.opencontainers.image.revision"}}')
[[ $revision == "$EXPECTED_REVISION" ]] || { echo '镜像提交标签不匹配。' >&2; exit 1; }
[[ $(docker image inspect "$IMAGE" --format '{{index .Config.Labels "io.platform.install-satori"}}') == true ]] || { echo '最终镜像必须包含发布运行时。' >&2; exit 1; }
export IMAGE_PLATFORM=$platform
export VERIFIED_IMAGE_ID
VERIFIED_IMAGE_ID=$(docker image inspect "$IMAGE" --format '{{.Id}}')
export VERIFY_ARTIFACT_DIR=$artifact
node --input-type=module -e '
  import { writeFileSync } from "node:fs";
  import { pathToFileURL } from "node:url";
  const { sourceIdentity } = await import(pathToFileURL(process.argv[2]).href);
  const source = sourceIdentity(process.argv[3]);
  if (process.env.CI === "true" && (source.dirty || source.commit !== process.env.EXPECTED_REVISION))
    throw new Error("发布工作区与待发布提交不一致。");
  writeFileSync(process.env.VERIFY_ARTIFACT_DIR + "/image-identity.json", JSON.stringify({
    image: process.env.IMAGE, imageId: process.env.VERIFIED_IMAGE_ID, platform: process.env.IMAGE_PLATFORM,
    checkedAt: new Date().toISOString(),
    commit: process.env.EXPECTED_REVISION, source, configuration: process.env.CONFIGURATION ?? "Release",
    installSatori: true, workflowRun: process.env.GITHUB_RUN_ID ?? null
  }, null, 2), { mode: 0o600 });
' image-record "$repo_dir/src/Platform.Web/ClientApp/scripts/verify.ts" "$repo_dir"
printf 'services:\n  app:\n    image: %s\n    platform: %s\n    pull_policy: never\n    ports: !override\n      - "127.0.0.1::8080"\n' "$IMAGE" "$platform" > "$context/image.yml"
started=1
"${compose[@]}" up -d --no-build --wait --wait-timeout 120
binding=$("${compose[@]}" port app 8080)
port=${binding##*:}
[[ $port =~ ^[0-9]+$ ]] || exit 1
export SMOKE_BASE_URL="http://127.0.0.1:$port"
# Verify Compose actually started the selected image, not merely a healthy container.
container=$("${compose[@]}" ps -q app)
[[ $(docker inspect "$container" --format '{{.Image}}') == "$VERIFIED_IMAGE_ID" ]] || exit 1
bash "$repo_dir/scripts/with-toolchain.sh" node scripts/deployment-smoke.ts --scope all
