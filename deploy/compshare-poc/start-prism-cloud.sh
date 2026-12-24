#!/usr/bin/env bash
set -Eeuo pipefail

PRISM_APP_DIR="${PRISM_APP_DIR:-/opt/prism-h3}"
PRISM_DATA_DIR="${PRISM_DATA_DIR:-/workspace/prism-h3-data}"
COMFYUI_DIR="${COMFYUI_DIR:-/workspace/ComfyUI}"
COMFYUI_PYTHON="${COMFYUI_PYTHON:-python3}"
COMFY_URL="${COMFY_URL:-http://127.0.0.1:8188}"
PRISM_WEB_HOST="${PRISM_WEB_HOST:-0.0.0.0}"
PRISM_WEB_PORT="${PRISM_WEB_PORT:-3000}"
PRISM_MANAGE_COMFYUI="${PRISM_MANAGE_COMFYUI:-1}"
COMFYUI_READY_TIMEOUT="${COMFYUI_READY_TIMEOUT:-120}"

export COMFY_URL
export PRISM_H3_BROWSER_COMFY_URL="${PRISM_H3_BROWSER_COMFY_URL-}"
export PRISM_H3_RUNTIME_PROFILE="${PRISM_H3_RUNTIME_PROFILE:-12gb_stable}"
export PRISM_H3_DISABLE_RTX_VFX="${PRISM_H3_DISABLE_RTX_VFX:-1}"
export PRISM_H3_ASSET_LIBRARY_PATH="${PRISM_H3_ASSET_LIBRARY_PATH:-${PRISM_DATA_DIR}/assets}"
export PRISM_H3_SETTINGS_PATH="${PRISM_H3_SETTINGS_PATH:-${PRISM_DATA_DIR}/settings.json}"
export HOST="${PRISM_WEB_HOST}"
export PORT="${PRISM_WEB_PORT}"

COMFYUI_INPUT_DIR="${COMFYUI_INPUT_DIR:-${PRISM_DATA_DIR}/input}"
COMFYUI_OUTPUT_DIR="${COMFYUI_OUTPUT_DIR:-${PRISM_DATA_DIR}/output}"
COMFYUI_TEMP_DIR="${COMFYUI_TEMP_DIR:-${PRISM_DATA_DIR}/temp}"
mkdir -p \
  "${PRISM_H3_ASSET_LIBRARY_PATH}" \
  "${COMFYUI_INPUT_DIR}" \
  "${COMFYUI_OUTPUT_DIR}" \
  "${COMFYUI_TEMP_DIR}" \
  "${PRISM_DATA_DIR}/logs"

if [[ ! -f "${PRISM_APP_DIR}/server.js" ]]; then
  echo "[prism-cloud] missing PRISM standalone server: ${PRISM_APP_DIR}/server.js" >&2
  exit 21
fi

SETTINGS_OUTPUT_DIR="${COMFYUI_OUTPUT_DIR}" SETTINGS_PATH="${PRISM_H3_SETTINGS_PATH}" node --input-type=module -e '
  import fs from "node:fs";
  import path from "node:path";
  const target = process.env.SETTINGS_PATH;
  const outputDirectory = path.resolve(process.env.SETTINGS_OUTPUT_DIR);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, JSON.stringify({
    comfyUrl: process.env.COMFY_URL,
    outputDirectory,
    knownOutputDirectories: [outputDirectory],
    backendProfiles: [],
    selectedBackendId: "",
    autoStartBackend: false
  }, null, 2) + "\n", "utf8");
'

COMFY_PID=""
WEB_PID=""

shutdown() {
  local exit_code=$?
  trap - EXIT INT TERM
  [[ -n "${WEB_PID}" ]] && kill "${WEB_PID}" 2>/dev/null || true
  [[ -n "${COMFY_PID}" ]] && kill "${COMFY_PID}" 2>/dev/null || true
  wait 2>/dev/null || true
  exit "${exit_code}"
}
trap shutdown EXIT INT TERM

if [[ "${PRISM_MANAGE_COMFYUI}" == "1" ]]; then
  if [[ ! -f "${COMFYUI_DIR}/main.py" ]]; then
    echo "[prism-cloud] missing ComfyUI runtime: ${COMFYUI_DIR}/main.py" >&2
    echo "[prism-cloud] build this overlay on a verified private H3/ComfyUI base image." >&2
    exit 20
  fi
  echo "[prism-cloud] starting private ComfyUI on 127.0.0.1:8188"
  cd "${COMFYUI_DIR}"
  comfy_extra_args=()
  if [[ -n "${COMFYUI_EXTRA_ARGS:-}" ]]; then
    read -r -a comfy_extra_args <<< "${COMFYUI_EXTRA_ARGS}"
  fi
  "${COMFYUI_PYTHON}" main.py \
    --listen 127.0.0.1 \
    --port 8188 \
    --input-directory "${COMFYUI_INPUT_DIR}" \
    --output-directory "${COMFYUI_OUTPUT_DIR}" \
    --temp-directory "${COMFYUI_TEMP_DIR}" \
    "${comfy_extra_args[@]}" &
  COMFY_PID=$!
else
  echo "[prism-cloud] using an externally managed ComfyUI at ${COMFY_URL}"
fi

echo "[prism-cloud] waiting for ComfyUI readiness"
ready=0
for ((attempt=1; attempt<=COMFYUI_READY_TIMEOUT; attempt++)); do
  if curl --fail --silent --show-error "${COMFY_URL}/system_stats" >/dev/null; then
    ready=1
    break
  fi
  if [[ -n "${COMFY_PID}" ]] && ! kill -0 "${COMFY_PID}" 2>/dev/null; then
    echo "[prism-cloud] ComfyUI exited before readiness" >&2
    wait "${COMFY_PID}" || true
    exit 22
  fi
  sleep 1
done
if [[ "${ready}" != "1" ]]; then
  echo "[prism-cloud] ComfyUI did not become ready within ${COMFYUI_READY_TIMEOUT}s" >&2
  exit 23
fi

echo "[prism-cloud] starting PRISM workbench on ${PRISM_WEB_HOST}:${PRISM_WEB_PORT}"
cd "${PRISM_APP_DIR}"
node server.js &
WEB_PID=$!

if [[ -n "${COMFY_PID}" ]]; then
  wait -n "${COMFY_PID}" "${WEB_PID}"
else
  wait "${WEB_PID}"
fi
