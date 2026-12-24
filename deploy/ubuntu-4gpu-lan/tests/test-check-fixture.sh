#!/usr/bin/env bash
set -Eeuo pipefail

PACKAGE_ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
BASH_BIN="${BASH_BIN:-bash}"
FIXTURE_ROOT="$(mktemp -d)"
STUB_BIN="${FIXTURE_ROOT}/bin"
mkdir -p "${STUB_BIN}" "${FIXTURE_ROOT}/comfy" "${FIXTURE_ROOT}/data" "${FIXTURE_ROOT}/app-parent"

cleanup() {
  rm -rf -- "${FIXTURE_ROOT}"
}
trap cleanup EXIT

printf '%s\n' '# --user-directory fixture marker' > "${FIXTURE_ROOT}/comfy/main.py"

printf '%s\n' '#!/usr/bin/env sh' 'exit 0' > "${FIXTURE_ROOT}/python"
printf '%s\n' '#!/usr/bin/env sh' 'printf "%s\n" v22.13.0' > "${FIXTURE_ROOT}/node"
if command -v chmod >/dev/null 2>&1; then
  chmod 0755 "${FIXTURE_ROOT}/python" "${FIXTURE_ROOT}/node"
fi

printf '%s\n' '#!/usr/bin/env sh' 'exit 0' > "${STUB_BIN}/getent"
printf '%s\n' \
  '#!/usr/bin/env sh' \
  'if [ "${1:-}" = "-L" ]; then' \
  '  for gpu in 0 1 2 3; do printf "GPU %s: Fixture GPU (UUID: GPU-fixture-%s)\n" "${gpu}" "${gpu}"; done' \
  'elif [ "${1:-}" = "--query-gpu=index,uuid" ]; then' \
  '  for gpu in 0 1 2 3; do printf "%s, GPU-fixture-%s\n" "${gpu}" "${gpu}"; done' \
  'fi' \
  > "${STUB_BIN}/nvidia-smi"
printf '%s\n' '#!/usr/bin/env sh' 'exit 0' > "${STUB_BIN}/ss"
printf '%s\n' \
  '#!/usr/bin/env sh' \
  'case "$*" in' \
  '  *"-o TARGET"*) printf "/\n" ;;' \
  '  *"-o SOURCE"*) printf "/dev/fixture\n" ;;' \
  '  *) exit 1 ;;' \
  'esac' \
  > "${STUB_BIN}/findmnt"
printf '%s\n' \
  '#!/usr/bin/env sh' \
  'if [ "${1:-}" = "-u" ]; then shift 2; fi' \
  'if [ "${1:-}" = "--" ]; then shift; fi' \
  'exec "$@"' \
  > "${STUB_BIN}/runuser"
printf '%s\n' \
  '#!/usr/bin/env node' \
  'const fs = require("node:fs");' \
  'const crypto = require("node:crypto");' \
  'for (const file of process.argv.slice(2)) {' \
  '  const hash = crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");' \
  '  console.log(`${hash}  ${file}`);' \
  '}' \
  > "${STUB_BIN}/sha256sum"
if command -v chmod >/dev/null 2>&1; then
  chmod 0755 "${STUB_BIN}"/*
fi

archive="${PACKAGE_ROOT}/artifacts/prism-h3-web-0.4.47-standalone.tgz"
archive_hash="$(node -e 'const fs=require("node:fs"),crypto=require("node:crypto"); process.stdout.write(crypto.createHash("sha256").update(fs.readFileSync(process.argv[1])).digest("hex").toUpperCase())' "${archive}")"
config_file="${FIXTURE_ROOT}/site.env"
printf '%s\n' \
  'PRISM_RUN_USER=fixture' \
  'PRISM_RUN_GROUP=fixture' \
  "COMFYUI_DIR=${FIXTURE_ROOT}/comfy" \
  "COMFYUI_PYTHON=${FIXTURE_ROOT}/python" \
  "PRISM_APP_DIR=${FIXTURE_ROOT}/app-parent/web" \
  "NODE_BIN=${FIXTURE_ROOT}/node" \
  "PRISM_DATA_ROOT=${FIXTURE_ROOT}/data/prism-h3-lanes" \
  'PRISM_ALLOW_OS_VOLUME=1' \
  'PRISM_WEB_BIND=127.0.0.1' \
  'COMFYUI_PORT_BASE=8288' \
  'PRISM_WEB_PORT_BASE=3001' \
  'LANE_COUNT=4' \
  'PRISM_GPU_INDEXES=0,1,2,3' \
  'PRISM_H3_RUNTIME_PROFILE=12gb_stable' \
  'PRISM_H3_DISABLE_RTX_VFX=1' \
  'COMFYUI_READY_TIMEOUT=300' \
  'COMFYUI_EXTRA_ARGS=' \
  "PRISM_WEB_ARCHIVE=${archive}" \
  "PRISM_WEB_ARCHIVE_SHA256=${archive_hash}" \
  'PRISM_WEB_BUILD_ID=prism-h3-web-0.4.47-20260825-locked-candidate' \
  > "${config_file}"

PATH="${STUB_BIN}:${PATH}" "${BASH_BIN}" "${PACKAGE_ROOT}/install-layout.sh" --config "${config_file}" --check \
  | grep -F 'CHECK_ONLY_COMPLETE: no files or services were changed' >/dev/null

assert_check_rejects() {
  local rejected_config="$1"
  local expected_message="$2"
  local output_file="${FIXTURE_ROOT}/rejected-output.txt"
  if PATH="${STUB_BIN}:${PATH}" "${BASH_BIN}" "${PACKAGE_ROOT}/install-layout.sh" --config "${rejected_config}" --check >"${output_file}" 2>&1; then
    printf 'expected install check to reject config: %s\n' "${rejected_config}" >&2
    exit 1
  fi
  grep -F "${expected_message}" "${output_file}" >/dev/null
}

os_volume_config="${FIXTURE_ROOT}/site-os-volume.env"
sed 's/^PRISM_ALLOW_OS_VOLUME=1$/PRISM_ALLOW_OS_VOLUME=0/' "${config_file}" > "${os_volume_config}"
assert_check_rejects "${os_volume_config}" 'PRISM_DATA_ROOT resolves to the OS root volume'

wide_bind_config="${FIXTURE_ROOT}/site-wide-bind.env"
sed 's/^PRISM_WEB_BIND=127\.0\.0\.1$/PRISM_WEB_BIND=0.0.0.0/' "${config_file}" > "${wide_bind_config}"
assert_check_rejects "${wide_bind_config}" 'refusing 0.0.0.0'

duplicate_gpu_config="${FIXTURE_ROOT}/site-duplicate-gpu.env"
sed 's/^PRISM_GPU_INDEXES=0,1,2,3$/PRISM_GPU_INDEXES=0,1,1,3/' "${config_file}" > "${duplicate_gpu_config}"
assert_check_rejects "${duplicate_gpu_config}" 'invalid or duplicate GPU index'

printf '%s\n' 'install-layout positive check and negative safety gates passed'
