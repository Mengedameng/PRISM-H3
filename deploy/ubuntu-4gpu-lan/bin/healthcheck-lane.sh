#!/usr/bin/env bash
set -Eeuo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=common.sh
source "${SCRIPT_DIR}/common.sh"

lane="${1:-}"
load_lane_config "${lane}"

curl --fail --silent --show-error "http://127.0.0.1:${COMFYUI_PORT}/system_stats" >/dev/null
status_json="$(curl --fail --silent --show-error "http://${PRISM_WEB_BIND}:${PRISM_WEB_PORT}/api/status")"
if [[ "${status_json}" != *'"online":true'* ]]; then
  printf 'lane-%s PRISM status is not online\n' "${lane}" >&2
  exit 70
fi
printf 'lane-%s healthy: GPU=%s UUID=%s comfy=%s web=%s\n' "${lane}" "${PHYSICAL_GPU_INDEX}" "${GPU_UUID:-unknown}" "${COMFYUI_PORT}" "${PRISM_WEB_PORT}"
