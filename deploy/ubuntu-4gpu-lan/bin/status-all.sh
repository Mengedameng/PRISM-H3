#!/usr/bin/env bash
set -Eeuo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=common.sh
source "${SCRIPT_DIR}/common.sh"

printf '%-6s %-5s %-12s %-12s %-12s %-8s\n' LANE GPU COMFY_SERVICE WEB_SERVICE HEALTH WEB_PORT
for lane in 1 2 3 4; do
  load_lane_config "${lane}"
  comfy_state="$(systemctl is-active "prism-h3-comfy@${lane}.service" 2>/dev/null || true)"
  web_state="$(systemctl is-active "prism-h3-web@${lane}.service" 2>/dev/null || true)"
  if "${SCRIPT_DIR}/healthcheck-lane.sh" "${lane}" >/dev/null 2>&1; then
    health=healthy
  else
    health=not-ready
  fi
  printf '%-6s %-5s %-12s %-12s %-12s %-8s\n' "${lane}" "${PHYSICAL_GPU_INDEX}" "${comfy_state}" "${web_state}" "${health}" "${PRISM_WEB_PORT}"
done

if command -v nvidia-smi >/dev/null 2>&1; then
  printf '\nGPU snapshot:\n'
  nvidia-smi --query-gpu=index,name,memory.used,memory.total,utilization.gpu --format=csv,noheader || true
fi

