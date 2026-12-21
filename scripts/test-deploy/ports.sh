# Sourced by the local deployment entry points (Bash, pipefail).
# HostConfig also includes stopped containers. NetworkSettings covers dynamic ports.
occupied_ports() {
  local skip=${1:-}
  ss -H -lntu | awk '{sub(/^.*:/,"",$5); print $5}' || return 1
  docker ps -aq | xargs -r docker inspect --format \
    '{{.Name}} {{json .HostConfig.PortBindings}} {{json .NetworkSettings.Ports}}' |
    awk -v skip="/$skip" '$1 != skip {print $2, $3}' | jq -r '.[]?[]?.HostPort'
}

# Caller holds the machine-wide allocation lock until both reservations are on disk.
first_available_port() {
  local base=$1 first=${2:-63001} last=${3:-65535} dir port
  local -A taken=()
  while read -r port; do
    if [[ $port =~ ^[0-9]+$ ]]; then taken[$port]=1; fi
  done
  for dir in "$base"/Platform-*-*; do
    [[ -d $dir ]] || continue
    port=${dir##*-}
    if [[ $port =~ ^[0-9]+$ ]]; then taken[$port]=1; fi
    if [[ -f $dir/.env && ! -L $dir/.env ]]; then
      port=$(awk -F= '$1=="PLATFORM_HTTPS_PORT" {print $2}' "$dir/.env") || return 1
      if [[ $port =~ ^[0-9]+$ ]]; then taken[$port]=1; fi
    fi
  done
  for ((port=first; port<=last; port++)); do
    if [[ ! ${taken[$port]+reserved} ]]; then echo "$port"; return; fi
  done
  echo "$first–$last 无可用端口。" >&2
  return 1
}

first_https_port() {
  first_available_port "$1" 8441 63000
}

# An absent setting denotes a pre-HTTPS instance. Never silently replace a bad binding.
https_port_of() {
  local port
  port=$(awk '/^PLATFORM_HTTPS_PORT=/' "$1/.env") || return 1
  [[ $port ]] || return 0
  port=${port#*=}
  if [[ ! $port =~ ^[1-9][0-9]{3,4}$ || $port -lt 8441 || $port -gt 63000 ]]; then
    echo '实例 HTTPS 端口无效。' >&2
    return 1
  fi
  echo "$port"
}

check_binding() {
  local container=$1 host=$2 port occupied owned
  shift 2
  # A running instance may already own one or both endpoints.
  owned=$(docker port "$container" 2>/dev/null | awk '{print $NF}') || owned=
  occupied=$(occupied_ports "$container") || return 1
  for port in "$@"; do
    if grep -Fxq "$host:$port" <<<"$owned"; then continue; fi
    if grep -Fxq "$port" <<<"$occupied"; then
      echo "端口 $port 已被占用，保留绑定，不替换其他环境。" >&2
      return 1
    fi
  done
}
