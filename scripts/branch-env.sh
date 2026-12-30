#!/usr/bin/env bash
# One optional Compose project per (worktree, branch, purpose).
set -euo pipefail
umask 077
export LC_ALL=C
fail() { echo "$*" >&2; exit 1; }
usage() { fail '用法：scripts/branch-env.sh {preview|test} {up|start|stop|status|destroy 实例名} 或 scripts/branch-env.sh preview seed'; }
kind=${1:-}; action=${2:-}
[[ $kind == preview || $kind == test ]] || usage
case $action in
  up|start|stop|status) [[ $# == 2 ]] || usage ;;
  seed) [[ $kind == preview && $# == 2 ]] || usage ;;
  destroy) [[ $# == 3 ]] || usage ;;
  *) usage ;;
esac
repo=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd -P)
cd "$repo"
[[ $repo =~ ^/pi/dev/worktrees/[A-Za-z0-9_][A-Za-z0-9_.-]*$ && -f .git ]] || fail '仅允许 /pi/dev/worktrees/<名称> 下的独立工作树。'
branch=$(git symbolic-ref --quiet --short HEAD) || fail '需要独立任务分支。'
[[ $branch != main ]] || fail '请从 main 新建任务分支。'
base=/docker
slug=$(printf '%s' "$branch" | tr -cs 'A-Za-z0-9' '-')
slug=${slug:0:64}; slug=${slug#-}; slug=${slug%-}
prefix="Platform-${slug:-branch}-$kind"
source scripts/test-deploy/ports.sh
source scripts/test-deploy/tls.sh

# Compose prefers shell variables over --env-file. Never inherit a different project's settings.
listen=${PLATFORM_LISTEN_HOST:-}; client=${PLATFORM_PREVIEW_CLIENT:-}
admin=${PLATFORM_TEST_ADMIN_USERNAME:-}; password=${PLATFORM_TEST_ADMIN_PASSWORD:-}
unset COMPOSE_PROJECT_NAME COMPOSE_FILE PLATFORM_INSTANCE_NAME PLATFORM_PROJECT_NAME PLATFORM_LISTEN_HOST PLATFORM_PORT \
  PLATFORM_HTTPS_PORT PLATFORM_TLS_SERIAL PLATFORM_PREVIEW_CLIENT PLATFORM_ADMIN_PASSWORD PLATFORM_XOR_KEY POSTGRES_USER POSTGRES_DB POSTGRES_PASSWORD \
  PLATFORM_TEST_ADMIN_USERNAME PLATFORM_TEST_ADMIN_PASSWORD PLATFORM_SMOKE_ENV_FILE SMOKE_BASE_URL RESET_SERVICE_TICKETS

initialize() {
  [[ $listen =~ ^([0-9]{1,3}\.){3}[0-9]{1,3}$ && $listen != 0.0.0.0 && $listen != 127.* ]] || fail '请指定本机专用 IPv4：PLATFORM_LISTEN_HOST。'
  ip -o -4 addr show | awk '{split($4,a,"/"); print a[1]}' | grep -Fxq "$listen" || fail '监听地址不在本机。'
  if [[ $kind == preview && $client ]]; then
    [[ $client =~ ^([0-9]{1,3}\.){3}[0-9]{1,3}$ ]] || fail '工作台附加地址 PLATFORM_PREVIEW_CLIENT 必须为 IPv4。'
  fi
  [[ $admin ]] || read -rp '测试管理员用户名：' admin
  [[ $password ]] || read -rsp '测试管理员口令：' password
  [[ $admin =~ ^[a-zA-Z0-9_.-]+$ && $password && $password != *[\'\\$'\r\n']* ]] || fail '账号或口令格式无效，口令请避开换行、单引号及反斜杠。'
  local used key dbpass
  used=$(occupied_ports)
  port=$(first_available_port "$base" <<<"$used")
  https_port=$(first_https_port "$base" <<<"$used")
  name=$prefix-$port
  dir=$base/$name
  key=$(openssl rand -hex 32); dbpass=$(openssl rand -hex 32)
  mkdir -m 0700 "$dir"
  printf '%s\n' "$repo" > "$dir/worktree"
  printf '%s\n' "$branch" > "$dir/branch"
  {
    printf 'PLATFORM_INSTANCE_NAME=%s\nPLATFORM_PROJECT_NAME=%s\n' "$name" "${name,,}"
    printf 'PLATFORM_LISTEN_HOST=%s\nPLATFORM_PORT=%s\nPLATFORM_HTTPS_PORT=%s\n' "$listen" "$port" "$https_port"
    printf "PLATFORM_ADMIN_PASSWORD='%s'\nPLATFORM_XOR_KEY=%s\n" "$password" "$key"
    printf 'POSTGRES_DB=platform\nPOSTGRES_USER=platform\nPOSTGRES_PASSWORD=%s\n' "$dbpass"
    if [[ $kind == preview ]]; then printf 'PLATFORM_PREVIEW_CLIENT=%s\n' "$client"; fi
  } > "$dir/.env"
  printf "SMOKE_BASE_URL=http://%s:%s\nPLATFORM_TEST_ADMIN_USERNAME=%s\nPLATFORM_TEST_ADMIN_PASSWORD='%s'\n" \
    "$listen" "$port" "$admin" "$password" > "$dir/smoke.env"
}

# Serialize allocation across branches, but do not hold the global lock during builds.
exec 8>"$base/.platform-ports.lock"
flock -x 8
dir=
for candidate in "$base/$prefix-"*; do
  [[ -d $candidate && ! -L $candidate && -f $candidate/branch ]] || continue
  [[ $(<"$candidate/branch") == "$branch" ]] || continue
  [[ $(<"$candidate/worktree") == "$repo" ]] || fail "同分支实例已绑定其他工作树：$candidate"
  [[ ! $dir ]] || fail '存在多个同用途绑定，请人工核对。'
  dir=$candidate
done
if [[ ! $dir ]]; then
  [[ $action == up ]] || fail '此分支尚未创建该用途的环境。'
  initialize
fi
unset password admin
name=${dir##*/}; port=${name##*-}; project=${name,,}
[[ $port =~ ^[0-9]{5}$ && $port -ge 63001 && $port -le 65535 && $name == "$prefix-$port" ]] || fail '实例目录不匹配。'
exec 7>"$dir/.lifecycle.lock"
flock -n 7 || fail '该实例正在操作中。'
for file in .env smoke.env; do
  [[ -f $dir/$file && ! -L $dir/$file && $(stat -c %a "$dir/$file") == 600 ]] || fail "$file 必须是权限 0600 的普通文件。"
done
grep -Fxq "PLATFORM_INSTANCE_NAME=$name" "$dir/.env" || fail '实例名与目录不匹配。'
grep -Fxq "PLATFORM_PROJECT_NAME=$project" "$dir/.env" || fail '项目名与目录不匹配。'
grep -Fxq "PLATFORM_PORT=$port" "$dir/.env" || fail 'HTTP 端口与目录不匹配。'
host=$(awk -F= '$1=="PLATFORM_LISTEN_HOST" {print $2}' "$dir/.env")
[[ $host =~ ^([0-9]{1,3}\.){3}[0-9]{1,3}$ && $host != 0.0.0.0 && $host != 127.* ]] || fail '实例监听地址无效。'
url=http://$host:$port
grep -Fxq "SMOKE_BASE_URL=$url" "$dir/smoke.env" || fail '冒烟地址与实例不匹配。'
https_port=$(https_port_of "$dir")
if [[ ! $https_port && $action == up ]]; then
  # Upgrade an HTTP-only binding in place before releasing the allocation lock.
  used=$(occupied_ports)
  https_port=$(first_https_port "$base" <<<"$used")
  printf 'PLATFORM_HTTPS_PORT=%s\n' "$https_port" >> "$dir/.env"
fi
if [[ $action != destroy ]]; then flock -u 8; fi
https_url=${https_port:+https://$host:$https_port}
printf '%s  %s  %s  %s\n' "$name" "$url" "$https_url" "$dir"
if [[ ! $https_port && ( $action == start || $action == seed ) ]]; then
  fail "请先执行 $kind up 为原实例添加 HTTPS。"
fi

if [[ $action == up ]]; then
  ensure_test_certificate "$dir" "$host" "$kind"
  PLATFORM_TLS_SERIAL=$(openssl x509 -in "$dir/tls.crt" -noout -serial)
  export PLATFORM_TLS_SERIAL
  install -m 0600 scripts/test-deploy/allowed-clients.env "$dir/allowed-clients.env"
  install -m 0600 scripts/test-deploy/compose.yml "$dir/compose.yml"
  if [[ $kind == preview ]]; then install -m 0600 scripts/test-deploy/preview.yml "$dir/preview.yml"; fi
fi
compose=(docker compose -p "$project" --env-file "$dir/.env" -f "$dir/compose.yml")
entry=app
if [[ $kind == test && ( -e $dir/fxiaoke.json || -L $dir/fxiaoke.json ) ]]; then
  [[ -f $dir/fxiaoke.json && ! -L $dir/fxiaoke.json && $(stat -c %a "$dir/fxiaoke.json") == 600 ]] || fail '纷享配置必须为权限 0600 的普通文件。'
  compose+=(-f "$repo/scripts/test-deploy/directory-sync.yml")
  if [[ -e $dir/sales-orders-web || -L $dir/sales-orders-web ]]; then
    [[ -d $dir/sales-orders-web && ! -L $dir/sales-orders-web && $(stat -c %a "$dir/sales-orders-web") == 700 ]] || fail '销售订单通信目录须为权限 0700 的独立目录。'
    compose+=(-f "$repo/scripts/test-deploy/sales-orders-web.yml")
  fi
fi
if [[ $kind == preview ]]; then
  export PLATFORM_WORKTREE=$repo NODE_VERSION SDK_VERSION
  NODE_VERSION=$(<.node-version); SDK_VERSION=$(jq -er .sdk.version src/global.json)
  compose+=(-f "$dir/preview.yml")
  if [[ $action == seed ]]; then compose+=(-f "$repo/scripts/test-deploy/seed.yml"); fi
  entry=vite
fi
# Validate the effective model without printing credentials, including before destructive actions.
"${compose[@]}" config --format json | jq -e --arg name "$name" --arg host "$host" --arg port "$port" --arg entry "$entry" --arg tls "$https_port" '
  (if $entry == "vite" then 63000 else 8080 end) as $httpTarget |
  ([[$port, $httpTarget]] + (if $tls == "" then [] else [[$tls, 8443]] end)) as $expected |
  .name == ($name|ascii_downcase) and
  (.services.app.image == (($name | ascii_downcase) + "-app:local")) and
  (.services | to_entries | all(.value.container_name == ($name + "-" + .key))) and
  ([.services[].ports[]?] | length == ($expected | length)) and
  ([.services[$entry].ports[] | select(.host_ip == $host and .protocol == "tcp") | [.published, .target]] | sort) == ($expected | sort) and
  ([.volumes[], .networks[]] | all((.name | startswith($name + "-")) and (.external != true))) and
  (if $entry == "vite" then .services.app.ports == null and .services.vite.volumes[0].read_only == true else true end)
' >/dev/null || fail 'Compose 项目、资源归属或端口配置不匹配。'

case $action in
  status) "${compose[@]}" ps -a; exit ;;
  stop) "${compose[@]}" stop; exit ;;
  destroy)
    [[ $3 == "$name" ]] || fail '销毁前须提供 status 显示的完整实例名。'
    exec 9>"$dir/.deploy.lock"; flock -n 9 || fail '该实例正在部署。'
    if [[ $kind == test && -d $dir/sales-orders-web ]]; then
      [[ ! -L $dir/sales-orders-web && -z $(ls -A -- "$dir/sales-orders-web") ]] || fail '请先停止销售订单网页连接器并核对通信目录。'
    fi
    "${compose[@]}" down --volumes
    if [[ $kind == test && -d $dir/sales-orders-web ]]; then rmdir -- "$dir/sales-orders-web"; fi
    for service in app vite seed; do
      tags=$(docker image ls "$project-$service" --format '{{.Repository}}:{{.Tag}}')
      if [[ $tags ]]; then printf '%s\n' "$tags" | xargs -r docker image rm; fi
    done
    if [[ -d $dir/deployments ]]; then
      history=$(mktemp -d "$base/.history-$name.XXXXXX")
      mv "$dir/deployments" "$history/"
      echo "保留部署记录和备份：$history"
    fi
    if [[ $kind == test ]]; then rm -f -- "$dir/fxiaoke.json"; fi
    rm -f -- "$dir"/{.env,smoke.env,tls.crt,tls.key,allowed-clients.env,worktree,branch,compose.yml,preview.yml,.deploy.lock,.lifecycle.lock}
    rmdir -- "$dir"
    exit ;;
  up)
    if [[ $kind == test ]]; then
      DEPLOY_SMOKE_MODE=api bash scripts/deploy.sh --env-dir "$dir"
      exit
    fi
    "${compose[@]}" build app vite
    [[ $(git symbolic-ref --short HEAD) == "$branch" ]] || fail '构建期间工作树分支已改变。'
    check_binding "$name-$entry" "$host" "$port" "$https_port"
    "${compose[@]}" up -d --no-build --wait ;;
  seed)
    "${compose[@]}" ps --format json db app cache vite | jq -se --arg project "$project" '
      (map(.Service) | sort) == ["app", "cache", "db", "vite"] and all(.Project == $project and .Health == "healthy")
    ' >/dev/null || fail '请先用 preview up 启动当前工作台。'
    "${compose[@]}" build seed
    [[ $(git symbolic-ref --short HEAD) == "$branch" ]] || fail '构建期间工作树分支已改变。'
    "${compose[@]}" run --rm --no-deps -T --name "$name-seed" seed ;;
  start)
    check_binding "$name-$entry" "$host" "$port" "$https_port"
    "${compose[@]}" start --wait ;;
esac
check_https "$dir" "$https_url"
out=$dir/deployments/$(date -u +%Y%m%dT%H%M%SZ)-smoke
if [[ $kind == preview ]]; then
  # Test the published path too. Only the disposable probe sees the smoke file, not the Vite server.
  curl --noproxy '*' -fsS --max-time 10 "$url/api/config" | jq -e 'type == "object"' >/dev/null
  mkdir -p "$out"
  docker run --rm --name "$name-smoke" --network "container:$name-vite" --user 0:0 --read-only \
    -v "$repo/scripts/deployment:/probe:ro" -v "$dir/smoke.env:/smoke.env:ro" -v "$out:/results" \
    -e PLATFORM_SMOKE_ENV_FILE=/smoke.env -e SMOKE_BASE_URL=http://127.0.0.1:63000 -e VERIFY_ARTIFACT_DIR=/results \
    "$project-vite:local" node /probe/api-smoke.ts
else
  PLATFORM_SMOKE_ENV_FILE=$dir/smoke.env VERIFY_ARTIFACT_DIR=$out node scripts/deployment/api-smoke.ts
fi
echo "就绪：$url  $https_url"
