#!/usr/bin/env bash
set -euo pipefail
umask 077

# Independent test deployment only. Run in the controlled .node-version environment.
usage() {
  printf '用法：deploy.sh --env-dir 环境目录 [--rollback 部署编号]\n' >&2
  exit 2
}
[[ $# -ge 2 && $1 == --env-dir && -n $2 && $2 != --* ]] || usage
root=$(cd -- "$2" && pwd -P) || exit 2
shift 2
rollback=
if [[ $# != 0 ]]; then
  [[ $# == 2 && $1 == --rollback && $2 =~ ^[0-9TZ-]+$ ]] || usage
  [[ ${CONFIRM_APPLICATION_ROLLBACK:-0} == 1 && ${RESET_SERVICE_TICKETS:-0} != 1 ]] || { echo '先核对应用与数据库兼容性，再设置CONFIRM_APPLICATION_ROLLBACK=1。' >&2; exit 1; }
  rollback="$root/deployments/$2.json"
fi
for file in compose.yml .env; do
  [[ -f $root/$file && -r $root/$file ]] || { printf '缺少可读的部署配置：%s/%s\n' "$root" "$file" >&2; exit 2; }
done
repo_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd -P)
if [[ $repo_dir == /pi/dev/Platform || -e $root/preview.yml || ( -f $root/worktree && $(<"$root/worktree") != "$repo_dir" ) ]]; then
  echo '禁止从主目录、跨工作树或对实时工作台执行测试站部署。' >&2; exit 1
fi
if [[ -f $root/branch ]]; then
  [[ -f $root/worktree && ${root##*/} == Platform-*-test-* && $(git -C "$repo_dir" symbolic-ref --short HEAD) == "$(<"$root/branch")" ]] || { echo '测试站分支不匹配。' >&2; exit 1; }
  source "$repo_dir/scripts/test-deploy/ports.sh"
  source "$repo_dir/scripts/test-deploy/tls.sh"
  unset PLATFORM_LISTEN_HOST PLATFORM_PORT PLATFORM_HTTPS_PORT
  host=$(awk -F= '$1=="PLATFORM_LISTEN_HOST" {print $2}' "$root/.env")
  https_port=$(https_port_of "$root")
  [[ $https_port ]] || { echo '请先执行 test up 为原实例添加 HTTPS。' >&2; exit 1; }
fi
source_dir="$repo_dir/src/Platform.Web"
recorder="$repo_dir/scripts/deployment/record.ts"
compose=(docker compose --env-file "$root/.env" -f "$root/compose.yml")
if [[ -f $root/branch && ( -e $root/fxiaoke.json || -L $root/fxiaoke.json ) ]]; then
  [[ -f $root/fxiaoke.json && ! -L $root/fxiaoke.json && $(stat -c %a "$root/fxiaoke.json") == 600 ]] || { echo '纷享配置必须为权限 0600 的普通文件。' >&2; exit 1; }
  compose+=(-f "$repo_dir/scripts/test-deploy/directory-sync.yml")
  if [[ -e $root/sales-orders-web || -L $root/sales-orders-web ]]; then
    [[ -d $root/sales-orders-web && ! -L $root/sales-orders-web && $(stat -c %a "$root/sales-orders-web") == 700 ]] || { echo '销售订单通信目录须为权限 0700 的独立目录。' >&2; exit 1; }
    compose+=(-f "$repo_dir/scripts/test-deploy/sales-orders-web.yml")
  fi
fi
export CONFIGURATION=Debug
export PLAYWRIGHT_BROWSERS_PATH=/user/nodejs-usage/tool/cache/ms-playwright
export PLATFORM_SMOKE_ENV_FILE=${PLATFORM_SMOKE_ENV_FILE:-$root/smoke.env}

exec 9>"$root/.deploy.lock"
flock -x 9
"${compose[@]}" config --quiet
built_image=$("${compose[@]}" config --format json | node --input-type=module -e '
  import { readFileSync } from "node:fs";
  const image = JSON.parse(readFileSync(0, "utf8")).services?.app?.image;
  if (typeof image === "string") console.log(image);
')
[[ $built_image =~ ^([a-z0-9]+([._-]+[a-z0-9]+)*):local$ ]] || {
  echo '应用服务须使用本地实例镜像名，格式为 <实例镜像仓库>:local。' >&2
  exit 1
}
image_repository=${BASH_REMATCH[1]}
cd "$source_dir/ClientApp"
bash "$repo_dir/scripts/with-toolchain.sh" pnpm install --frozen-lockfile
bash "$repo_dir/scripts/with-toolchain.sh" node scripts/deployment-smoke.ts --check-config
case ${DEPLOY_SMOKE_MODE:-browser} in
  browser)
    bash "$repo_dir/scripts/with-toolchain.sh" pnpm test:e2e:install
    bash "$repo_dir/scripts/with-toolchain.sh" node scripts/deployment-smoke.ts --check-browser
    ;;
  api) echo '本次使用接口冒烟；浏览器页面由远程浏览器单独验收。' ;;
  *) echo 'DEPLOY_SMOKE_MODE 仅支持 browser 或 api。' >&2; exit 2 ;;
esac

id="$(date -u +%Y%m%dT%H%M%SZ)-$BASHPID"
mkdir -p "$root/deployments"
record="$root/deployments/$id.json"
build_dir=$(mktemp -d "$root/image.XXXXXX")
export APP_BUILD_CONTEXT=$build_dir
cleanup() {
  result=$?
  trap - EXIT INT TERM
  if [[ -f $record ]]; then
    node "$recorder" finish "$record" "$result" || result=1
    echo "部署记录：$record"
  fi
  rm -rf -- "$build_dir"
  exit "$result"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
export DEPLOY_PREVIOUS_REF="$image_repository:$id-previous"
export DEPLOY_PREVIOUS_ID=
container=$("${compose[@]}" ps -a -q app)
if [[ -n $container ]]; then
  DEPLOY_PREVIOUS_ID=$(docker inspect "$container" --format '{{.Image}}')
  # Pin the previous image before the build can overwrite the ordinary local tag.
  docker image tag "$DEPLOY_PREVIOUS_ID" "$DEPLOY_PREVIOUS_REF"
fi
export DEPLOY_CANDIDATE_REF="$image_repository:$id-candidate"
export DEPLOY_CANDIDATE_ID
if [[ -n $rollback ]]; then
  selected=$(node "$recorder" rollback-ref "$rollback")
  [[ $selected == "$image_repository:"* ]] || { echo '回退镜像不属于当前实例的镜像仓库。' >&2; exit 1; }
  expected=$(node "$recorder" rollback-id "$rollback")
  DEPLOY_CANDIDATE_ID=$(docker image inspect "$selected" --format '{{.Id}}')
  [[ $DEPLOY_CANDIDATE_ID == "$expected" ]] || { echo '上一版镜像身份不匹配。' >&2; exit 1; }
  docker image tag "$DEPLOY_CANDIDATE_ID" "$DEPLOY_CANDIDATE_REF"
  export DEPLOY_ROLLBACK_OF=$rollback
else
  unset DEPLOY_ROLLBACK_OF
  cp -- "$source_dir/Dockerfile" "$build_dir/Dockerfile"
  cd "$repo_dir"
  bash scripts/with-toolchain.sh dotnet publish src/Platform.Web/Platform.Web.csproj -c Debug -m:1 \
    -o "$build_dir/publish/linux/amd64"
  APP_BUILD_CONTEXT="$build_dir" "${compose[@]}" build app
  DEPLOY_CANDIDATE_ID=$(docker image inspect "$built_image" --format '{{.Id}}')
  docker image tag "$DEPLOY_CANDIDATE_ID" "$DEPLOY_CANDIDATE_REF"
fi
node "$recorder" create "$record"
# Every replacement, including rollback, uses the recorded immutable local image.
printf 'services:\n  app:\n    image: %s\n    pull_policy: never\n' "$DEPLOY_CANDIDATE_REF" > "$build_dir/application.yml"
application=("${compose[@]}" -f "$build_dir/application.yml")
"${compose[@]}" up -d --no-build --no-recreate --wait db cache
if [[ ${RESET_SERVICE_TICKETS:-0} == 1 ]]; then
  "${compose[@]}" exec -T db sh -ec ': "${POSTGRES_USER:?}" "${POSTGRES_DB:?}"'
  "${compose[@]}" stop app
  backup="$root/deployments/$id-before-ticket-reset.dump"
  if ! "${compose[@]}" exec -T db sh -ec 'exec pg_dump -Fc -U "$POSTGRES_USER" -d "$POSTGRES_DB"' > "$backup" || [[ ! -s $backup ]]; then
    rm -f -- "$backup"
    echo '数据库快照失败，工单表未删除。' >&2
    exit 1
  fi
  "${compose[@]}" exec -T db sh -ec 'exec psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 -1 -f -' <<'SQL'
TRUNCATE TABLE "ServiceTicketLifecycleEvents", "ServiceTicketFollowUps", "FaultHandlingTickets", "ServiceTickets"
    CONTINUE IDENTITY RESTRICT;
SQL
fi
if [[ -f $root/branch ]]; then
  [[ $(git -C "$repo_dir" symbolic-ref --short HEAD) == "$(<"$root/branch")" ]] || exit 1
  check_binding "${root##*/}-app" "$host" "${root##*-}" "$https_port"
fi
"${application[@]}" up -d --no-build --no-deps --wait app
container=$("${application[@]}" ps -q app)
[[ $(docker inspect "$container" --format '{{.Image}}') == "$DEPLOY_CANDIDATE_ID" ]] || exit 1
"${application[@]}" ps
if [[ -f $root/branch ]]; then check_https "$root" "https://$host:$https_port"; fi
cd "$repo_dir"
export VERIFY_ARTIFACT_DIR="$root/deployments/$id-smoke"
# Retain the exact smoke result beside its deployment record.
cd "$source_dir/ClientApp"
if [[ ${DEPLOY_SMOKE_MODE:-browser} == api ]]; then
  bash "$repo_dir/scripts/with-toolchain.sh" node "$repo_dir/scripts/deployment/api-smoke.ts"
else
  bash "$repo_dir/scripts/with-toolchain.sh" node scripts/deployment-smoke.ts --scope "${DEPLOY_SMOKE_SCOPE:-all}"
fi
