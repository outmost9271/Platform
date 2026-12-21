# Only for isolated test deployments. Never place keys in the worktree or build context.
ensure_test_certificate() (
  set -eu
  umask 077
  local dir=$1 host=$2 kind=$3 tmp file
  for file in "$dir/tls.crt" "$dir/tls.key"; do
    [[ ! -L $file ]] || { echo '证书和私钥不能是符号链接。' >&2; exit 1; }
  done
  if [[ ! -s $dir/tls.key || ! -s $dir/tls.crt ]] ||
     ! openssl x509 -in "$dir/tls.crt" -noout -checkend 604800 >/dev/null ||
     ! openssl verify -CAfile "$dir/tls.crt" -verify_ip "$host" -purpose sslserver "$dir/tls.crt" >/dev/null ||
     ! cmp -s <(openssl x509 -in "$dir/tls.crt" -noout -pubkey) <(openssl pkey -in "$dir/tls.key" -passin pass: -pubout); then
    tmp=$(mktemp -d "$dir/.tls.XXXXXX")
    trap 'rm -rf -- "$tmp"' EXIT
    openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -noenc -days 365 \
      -subj "/CN=$host" -addext "subjectAltName=IP:$host" -addext 'basicConstraints=critical,CA:FALSE' \
      -addext 'extendedKeyUsage=serverAuth' -keyout "$tmp/tls.key" -out "$tmp/tls.crt"
    mv -f "$tmp/tls.key" "$tmp/tls.crt" "$dir/"
  fi
  chmod 0600 "$dir/tls.key" "$dir/tls.crt"
  # Compose mounts file-backed secrets as-is. The Vite image runs as node, not root.
  if [[ $kind == preview ]]; then chown 1000 "$dir/tls.key" "$dir/tls.crt"; fi
)

check_https() {
  local dir=$1 url=$2
  curl --noproxy '*' --cacert "$dir/tls.crt" -fsS --max-time 10 "$url/api/config" |
    jq -e 'type == "object"' >/dev/null
}
