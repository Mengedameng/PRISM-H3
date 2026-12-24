#!/usr/bin/env bash
set -Eeuo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=common.sh
source "${SCRIPT_DIR}/common.sh"
lane="${1:-}"
if [[ ! "${lane}" =~ ^[1-4]$ ]]; then
  printf 'usage: %s <1|2|3|4>\n' "$0" >&2
  exit 80
fi
if [[ "${EUID}" -ne 0 ]]; then
  printf 'run as root or with sudo\n' >&2
  exit 81
fi
load_lane_config "${lane}"

if ! systemctl is-active --quiet "prism-h3-comfy@${lane}.service"; then
  if ! command -v nvidia-smi >/dev/null 2>&1; then
    printf '%s\n' 'nvidia-smi is required before starting a lane' >&2
    exit 85
  fi
  busy_processes="$({ nvidia-smi --query-compute-apps=gpu_uuid,pid,process_name --format=csv,noheader,nounits 2>/dev/null || true; } \
    | awk -F',' -v target="${GPU_UUID}" '{gsub(/^[[:space:]]+|[[:space:]]+$/, "", $1); if ($1 == target) print $0}')"
  if [[ -n "${busy_processes}" ]]; then
    printf 'lane-%s target GPU is already running compute processes; refusing to collide:\n%s\n' "${lane}" "${busy_processes}" >&2
    printf '%s\n' 'Stop or reassign the existing workload explicitly, then run start-one again.' >&2
    exit 86
  fi
fi

systemctl start "prism-h3-comfy@${lane}.service"
systemctl start "prism-h3-web@${lane}.service"

attempt_limit="$((COMFYUI_READY_TIMEOUT / 2 + 15))"
for ((attempt=1; attempt<=attempt_limit; attempt++)); do
  if "${SCRIPT_DIR}/healthcheck-lane.sh" "${lane}" >/dev/null 2>&1; then
    "${SCRIPT_DIR}/healthcheck-lane.sh" "${lane}"
    exit 0
  fi
  if ! systemctl is-active --quiet "prism-h3-comfy@${lane}.service"; then
    printf 'lane-%s ComfyUI service stopped; inspect journal before any retry\n' "${lane}" >&2
    exit 82
  fi
  if ! systemctl is-active --quiet "prism-h3-web@${lane}.service"; then
    printf 'lane-%s PRISM Web service stopped; inspect journal before any retry\n' "${lane}" >&2
    exit 83
  fi
  sleep 2
done

printf 'lane-%s did not become healthy; inspect journal before any retry\n' "${lane}" >&2
exit 84
