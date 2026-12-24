#!/usr/bin/env bash
set -Eeuo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=common.sh
source "${SCRIPT_DIR}/common.sh"

lane="${1:-}"
load_lane_config "${lane}"

if [[ ! -f "${COMFYUI_DIR}/main.py" ]]; then
  printf 'missing ComfyUI main.py: %s\n' "${COMFYUI_DIR}/main.py" >&2
  exit 50
fi
if [[ ! -x "${COMFYUI_PYTHON}" ]]; then
  printf 'ComfyUI Python is not executable: %s\n' "${COMFYUI_PYTHON}" >&2
  exit 51
fi

mkdir -p "${LANE_INPUT_DIR}" "${LANE_OUTPUT_DIR}" "${LANE_TEMP_DIR}" "${LANE_USER_DIR}" "${LANE_LOG_DIR}"

export CUDA_DEVICE_ORDER=PCI_BUS_ID
export CUDA_VISIBLE_DEVICES="${GPU_UUID:-${PHYSICAL_GPU_INDEX}}"

extra_args=()
if [[ -n "${COMFYUI_EXTRA_ARGS:-}" ]]; then
  read -r -a extra_args <<< "${COMFYUI_EXTRA_ARGS}"
fi

printf '[lane-%s] starting ComfyUI on physical GPU %s (%s), loopback port %s\n' "${lane}" "${PHYSICAL_GPU_INDEX}" "${GPU_UUID:-index-binding}" "${COMFYUI_PORT}"
cd "${COMFYUI_DIR}"
exec "${COMFYUI_PYTHON}" main.py \
  --listen 127.0.0.1 \
  --port "${COMFYUI_PORT}" \
  --input-directory "${LANE_INPUT_DIR}" \
  --output-directory "${LANE_OUTPUT_DIR}" \
  --temp-directory "${LANE_TEMP_DIR}" \
  --user-directory "${LANE_USER_DIR}" \
  "${extra_args[@]}"
