#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."

# Invoke with the project's controlled Node.js 26 environment.
if [[ $(uname -s) != Linux ]]; then
  printf '%s\n' '此运行器需要Linux或WSL；其他平台可使用固定镜像的持续集成任务。' >&2
  exit 1
fi
node_major=$(node -p 'process.versions.node.split(".")[0]')
if [[ $node_major != 26 ]]; then
  printf '%s\n' '请先启用项目要求的Node.js 26，再运行容器截图检查。' >&2
  exit 1
fi
node_binary=$(node -p 'require("node:fs").realpathSync(process.execPath)')
image=$(node -p 'JSON.parse(require("node:fs").readFileSync("tests/ui/baselines/manifest.json", "utf8")).image')

docker run --rm --init --ipc=host \
  -e "CI=${CI:-}" \
  -e UI_BASELINE_ENV=playwright-1.56.1-noble \
  -v "$PWD:/work" \
  -v "$node_binary:/usr/local/bin/node:ro" \
  -w /work "$image" \
  node node_modules/@playwright/test/cli.js test --config playwright.ui.config.ts "$@"
