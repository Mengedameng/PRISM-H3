#!/usr/bin/env bash
set -Eeuo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=common.sh
source "${SCRIPT_DIR}/common.sh"

lane="${1:-}"
load_lane_config "${lane}"

if [[ ! -f "${PRISM_APP_DIR}/server.js" ]]; then
  printf 'missing PRISM standalone server: %s\n' "${PRISM_APP_DIR}/server.js" >&2
  exit 60
fi
if [[ ! -x "${NODE_BIN}" ]]; then
  printf 'Node.js is not executable: %s\n' "${NODE_BIN}" >&2
  exit 61
fi

mkdir -p "${LANE_ASSET_DIR}" "${LANE_LOG_DIR}"

export COMFY_URL="http://127.0.0.1:${COMFYUI_PORT}"
export PRISM_H3_BROWSER_COMFY_URL=""
export PRISM_H3_RUNTIME_PROFILE
export PRISM_H3_DISABLE_RTX_VFX
export PRISM_H3_ASSET_LIBRARY_PATH="${LANE_ASSET_DIR}"
export PRISM_H3_SETTINGS_PATH="${LANE_SETTINGS_PATH}"
export HOST="${PRISM_WEB_BIND}"
export PORT="${PRISM_WEB_PORT}"

SETTINGS_OUTPUT_DIR="${LANE_OUTPUT_DIR}" \
SETTINGS_PATH="${LANE_SETTINGS_PATH}" \
COMFY_URL="${COMFY_URL}" \
"${NODE_BIN}" --input-type=module -e '
  import fs from "node:fs";
  import path from "node:path";
  const target = process.env.SETTINGS_PATH;
  const outputDirectory = path.resolve(process.env.SETTINGS_OUTPUT_DIR);
  let current = {};
  if (fs.existsSync(target)) {
    try { current = JSON.parse(fs.readFileSync(target, "utf8")); } catch {}
  }
  const next = {
    ...current,
    comfyUrl: process.env.COMFY_URL,
    outputDirectory,
    knownOutputDirectories: Array.from(new Set([outputDirectory, ...(current.knownOutputDirectories || [])])),
    autoStartBackend: false
  };
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, JSON.stringify(next, null, 2) + "\n", "utf8");
'

wait_for_url "${COMFY_URL}/system_stats" "${COMFYUI_READY_TIMEOUT}" "lane-${lane} ComfyUI"

printf '[lane-%s] starting PRISM Web on %s:%s\n' "${lane}" "${PRISM_WEB_BIND}" "${PRISM_WEB_PORT}"
cd "${PRISM_APP_DIR}"
exec "${NODE_BIN}" server.js
