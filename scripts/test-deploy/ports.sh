# Sourced by the local deployment entry points (Bash, pipefail).
# HostConfig also includes stopped containers. NetworkSettings covers dynamic ports.
occupied_ports() {
  local skip=${1:-}
  ss -H -lntu | awk '{sub(/^.*:/,"",$5); print $5}' || return 1
  docker ps -aq | xargs -r docker inspect --format \
    '{{.Name}} {{json .HostConfig.PortBindings}} {{json .NetworkSettings.Ports}}' |
    awk -v skip="/$skip" '$1 != skip {print $2, $3}' | jq -r '.[]?[]?.HostPort'
}

# Caller holds the machine-wide allocation lock until the directory exists.
first_available_port() {
  local base=$1 dir port
  local -A taken=()
  while read -r port; do
    if [[ $port =~ ^[0-9]+$ ]]; then taken[$port]=1; fi
  done
  for dir in "$base"/Platform-*-*; do
    [[ -d $dir ]] || continue
    port=${dir##*-}
    if [[ $port =~ ^[0-9]+$ ]]; then taken[$port]=1; fi
  done
  for ((port=63001; port<=65535; port++)); do
    if [[ ! ${taken[$port]+reserved} ]]; then echo "$port"; return; fi
  done
  echo '63001–65535 无可用端口。' >&2
  return 1
}

check_binding() {
  local container=$1 host=$2 port=$3 occupied
  # A running instance may already own its binding. Ignore only its own stopped mapping.
  if docker port "$container" 2>/dev/null | grep -Fq -- " -> $host:$port"; then return 0; fi
  occupied=$(occupied_ports "$container") || return 1
  if grep -Fxq "$port" <<<"$occupied"; then
    echo "端口 $port 已被占用，保留绑定，不替换其他环境。" >&2
    return 1
  fi
}
