#!/usr/bin/env bash
set -Eeuo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
CONFIG_FILE=""
MODE=""
CONFIG_ROOT="${PRISM_CONFIG_ROOT:-/etc/prism-h3}"
INSTALL_ROOT="${PRISM_INSTALL_ROOT:-/opt/prism-h3-lanes}"
SYSTEMD_ROOT="${PRISM_SYSTEMD_ROOT:-/etc/systemd/system}"

usage() {
  printf 'usage: %s --config /path/to/site.env --check|--apply\n' "$0" >&2
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --config)
      CONFIG_FILE="${2:-}"
      shift 2
      ;;
    --check|--apply)
      MODE="$1"
      shift
      ;;
    *)
      usage
      exit 110
      ;;
  esac
done

if [[ -z "${CONFIG_FILE}" || -z "${MODE}" || ! -r "${CONFIG_FILE}" ]]; then
  usage
  exit 111
fi

# shellcheck disable=SC1090
source "${CONFIG_FILE}"

required_variables=(
  PRISM_RUN_USER PRISM_RUN_GROUP COMFYUI_DIR COMFYUI_PYTHON PRISM_APP_DIR NODE_BIN
  PRISM_DATA_ROOT PRISM_ALLOW_OS_VOLUME PRISM_WEB_BIND COMFYUI_PORT_BASE PRISM_WEB_PORT_BASE LANE_COUNT
  PRISM_GPU_INDEXES
  PRISM_H3_RUNTIME_PROFILE PRISM_H3_DISABLE_RTX_VFX COMFYUI_READY_TIMEOUT
  PRISM_WEB_ARCHIVE PRISM_WEB_ARCHIVE_SHA256 PRISM_WEB_BUILD_ID
)
for variable_name in "${required_variables[@]}"; do
  if [[ -z "${!variable_name:-}" ]]; then
    printf 'missing required config variable: %s\n' "${variable_name}" >&2
    exit 112
  fi
done

if [[ "${LANE_COUNT}" != "4" ]]; then
  printf 'LANE_COUNT must be 4 for this package; received %s\n' "${LANE_COUNT}" >&2
  exit 113
fi
if [[ "${PRISM_ALLOW_OS_VOLUME}" != "0" && "${PRISM_ALLOW_OS_VOLUME}" != "1" ]]; then
  printf 'PRISM_ALLOW_OS_VOLUME must be 0 or 1; received %s\n' "${PRISM_ALLOW_OS_VOLUME}" >&2
  exit 144
fi
for absolute_name in COMFYUI_DIR COMFYUI_PYTHON PRISM_APP_DIR NODE_BIN PRISM_DATA_ROOT; do
  if [[ "${!absolute_name}" != /* ]]; then
    printf 'config path must be absolute: %s=%s\n' "${absolute_name}" "${!absolute_name}" >&2
    exit 145
  fi
done
for protected_path in "${PRISM_APP_DIR}" "${PRISM_DATA_ROOT}" "${CONFIG_ROOT}" "${INSTALL_ROOT}"; do
  case "${protected_path}" in
    /|/opt|/etc|/home|/root|/mnt|/media)
      printf 'refusing broad deployment path: %s\n' "${protected_path}" >&2
      exit 146
      ;;
  esac
done
for numeric_name in COMFYUI_PORT_BASE PRISM_WEB_PORT_BASE COMFYUI_READY_TIMEOUT; do
  if [[ ! "${!numeric_name}" =~ ^[0-9]+$ ]]; then
    printf 'config value must be a positive integer: %s=%s\n' "${numeric_name}" "${!numeric_name}" >&2
    exit 138
  fi
done
if [[ "${COMFYUI_PORT_BASE}" -lt 1024 || "$((COMFYUI_PORT_BASE + 3))" -gt 65535 || "${PRISM_WEB_PORT_BASE}" -lt 1024 || "$((PRISM_WEB_PORT_BASE + 3))" -gt 65535 ]]; then
  printf '%s\n' 'configured four-port ranges must stay within 1024..65535' >&2
  exit 139
fi
if [[ "${COMFYUI_PORT_BASE}" -le "$((PRISM_WEB_PORT_BASE + 3))" && "${PRISM_WEB_PORT_BASE}" -le "$((COMFYUI_PORT_BASE + 3))" ]]; then
  printf '%s\n' 'ComfyUI and PRISM Web port ranges overlap' >&2
  exit 140
fi
if [[ "${PRISM_WEB_BIND}" == "0.0.0.0" ]]; then
  printf '%s\n' 'PRISM_WEB_BIND must be a specific loopback or LAN address; refusing 0.0.0.0' >&2
  exit 114
fi
if [[ ! "${PRISM_WEB_BIND}" =~ ^([0-9]{1,3}\.){3}[0-9]{1,3}$ ]]; then
  printf 'PRISM_WEB_BIND must be a concrete IPv4 address; received %s\n' "${PRISM_WEB_BIND}" >&2
  exit 147
fi
if [[ "${PRISM_WEB_BIND}" != "127.0.0.1" ]]; then
  if ! command -v ip >/dev/null 2>&1; then
    printf '%s\n' 'ip command is required to verify PRISM_WEB_BIND' >&2
    exit 148
  fi
  if ! ip -o -4 addr show | awk '{print $4}' | cut -d/ -f1 | grep -Fx "${PRISM_WEB_BIND}" >/dev/null; then
    printf 'PRISM_WEB_BIND is not assigned to this server: %s\n' "${PRISM_WEB_BIND}" >&2
    exit 149
  fi
fi
if ! getent passwd "${PRISM_RUN_USER}" >/dev/null; then
  printf 'run user does not exist: %s\n' "${PRISM_RUN_USER}" >&2
  exit 115
fi
if ! getent group "${PRISM_RUN_GROUP}" >/dev/null; then
  printf 'run group does not exist: %s\n' "${PRISM_RUN_GROUP}" >&2
  exit 116
fi
if [[ ! -f "${COMFYUI_DIR}/main.py" ]]; then
  printf 'missing existing ComfyUI: %s\n' "${COMFYUI_DIR}/main.py" >&2
  exit 117
fi
if [[ ! -x "${COMFYUI_PYTHON}" ]]; then
  printf 'invalid ComfyUI Python: %s\n' "${COMFYUI_PYTHON}" >&2
  exit 118
fi
if [[ ! -x "${NODE_BIN}" ]]; then
  printf 'invalid Node.js executable: %s\n' "${NODE_BIN}" >&2
  exit 119
fi

node_version="$("${NODE_BIN}" --version | sed 's/^v//')"
node_major="${node_version%%.*}"
node_rest="${node_version#*.}"
node_minor="${node_rest%%.*}"
if [[ ! "${node_major}" =~ ^[0-9]+$ || ! "${node_minor}" =~ ^[0-9]+$ || "${node_major}" -lt 22 || ( "${node_major}" -eq 22 && "${node_minor}" -lt 13 ) ]]; then
  printf 'Node.js 22.13 or newer is required; found %s\n' "${node_version}" >&2
  exit 120
fi

if ! grep -R --include='*.py' -m 1 -q -- '--user-directory' "${COMFYUI_DIR}" 2>/dev/null; then
  printf '%s\n' 'existing ComfyUI source does not expose --user-directory; four-process user/database isolation must be resolved first' >&2
  exit 121
fi

if command -v nvidia-smi >/dev/null 2>&1; then
  gpu_count="$(nvidia-smi -L 2>/dev/null | grep -c '^GPU ' || true)"
  if [[ "${gpu_count}" -lt 4 ]]; then
    printf 'four visible NVIDIA GPUs are required; found %s\n' "${gpu_count}" >&2
    exit 122
  fi
else
  printf '%s\n' 'nvidia-smi is required' >&2
  exit 123
fi
IFS=',' read -r -a selected_gpu_indexes <<< "${PRISM_GPU_INDEXES}"
if [[ "${#selected_gpu_indexes[@]}" -ne 4 ]]; then
  printf 'PRISM_GPU_INDEXES must contain exactly four comma-separated indexes; received %s\n' "${PRISM_GPU_INDEXES}" >&2
  exit 141
fi
declare -A seen_gpu_indexes=()
selected_gpu_uuids=()
gpu_inventory="$(nvidia-smi --query-gpu=index,uuid --format=csv,noheader,nounits 2>/dev/null)"
for array_index in 0 1 2 3; do
  gpu_index="${selected_gpu_indexes[$array_index]//[[:space:]]/}"
  if [[ ! "${gpu_index}" =~ ^[0-9]+$ ]] || [[ -n "${seen_gpu_indexes[$gpu_index]:-}" ]]; then
    printf 'invalid or duplicate GPU index in PRISM_GPU_INDEXES: %s\n' "${gpu_index}" >&2
    exit 142
  fi
  seen_gpu_indexes[$gpu_index]=1
  gpu_uuid="$(printf '%s\n' "${gpu_inventory}" | awk -F',' -v target="${gpu_index}" '{gsub(/[[:space:]]/, "", $1); gsub(/^[[:space:]]+|[[:space:]]+$/, "", $2); if ($1 == target) print $2}')"
  if [[ -z "${gpu_uuid}" || "${gpu_uuid}" != GPU-* ]]; then
    printf 'could not resolve GPU index %s to a physical GPU UUID\n' "${gpu_index}" >&2
    exit 143
  fi
  selected_gpu_indexes[$array_index]="${gpu_index}"
  selected_gpu_uuids[$array_index]="${gpu_uuid}"
done

if [[ "${PRISM_WEB_ARCHIVE}" != /* ]]; then
  PRISM_WEB_ARCHIVE="$(cd -- "$(dirname -- "${CONFIG_FILE}")" && pwd)/${PRISM_WEB_ARCHIVE#./}"
fi
if [[ ! -f "${PRISM_WEB_ARCHIVE}" ]]; then
  printf 'missing PRISM Web archive: %s\n' "${PRISM_WEB_ARCHIVE}" >&2
  exit 124
fi
archive_hash="$(sha256sum "${PRISM_WEB_ARCHIVE}" | awk '{print toupper($1)}')"
expected_hash="$(printf '%s' "${PRISM_WEB_ARCHIVE_SHA256}" | tr '[:lower:]' '[:upper:]')"
if [[ "${archive_hash}" != "${expected_hash}" ]]; then
  printf 'PRISM Web archive hash mismatch: expected %s actual %s\n' "${expected_hash}" "${archive_hash}" >&2
  exit 125
fi
archive_listing="$(tar -tzf "${PRISM_WEB_ARCHIVE}")"
archive_roots="$(printf '%s\n' "${archive_listing}" | awk -F/ 'NF > 1 && $1 != "." && $1 != "" {print $1}' | sort -u)"
archive_root_count="$(printf '%s\n' "${archive_roots}" | awk 'NF {count++} END {print count+0}')"
if [[ "${archive_root_count}" != "1" ]]; then
  printf 'PRISM Web archive must contain exactly one top-level directory; found %s\n' "${archive_root_count}" >&2
  exit 130
fi
archive_root="$(printf '%s\n' "${archive_roots}" | awk 'NF {print; exit}')"
if ! printf '%s\n' "${archive_listing}" | grep -Fx "${archive_root}/server.js" >/dev/null; then
  printf '%s\n' 'PRISM Web archive does not contain a root-level server.js' >&2
  exit 130
fi
if ! tar -xOzf "${PRISM_WEB_ARCHIVE}" "${archive_root}/PRISM_WEB_BUILD_ID" 2>/dev/null | grep -Fx "${PRISM_WEB_BUILD_ID}" >/dev/null; then
  printf 'PRISM Web archive build id mismatch: %s\n' "${PRISM_WEB_BUILD_ID}" >&2
  exit 131
fi

if [[ "${PRISM_DATA_ROOT}" == "/" || "${PRISM_DATA_ROOT}" == "/home" || "${PRISM_DATA_ROOT}" == "/root" ]]; then
  printf 'unsafe PRISM_DATA_ROOT: %s\n' "${PRISM_DATA_ROOT}" >&2
  exit 126
fi
data_parent="$(dirname -- "${PRISM_DATA_ROOT}")"
if [[ ! -d "${data_parent}" ]]; then
  printf 'data parent does not exist; verify the 8TB mount first: %s\n' "${data_parent}" >&2
  exit 132
fi
if ! command -v findmnt >/dev/null 2>&1; then
  printf '%s\n' 'findmnt is required to verify the data volume' >&2
  exit 150
fi
data_mount_target="$(findmnt -n -o TARGET -T "${data_parent}" 2>/dev/null || true)"
data_mount_source="$(findmnt -n -o SOURCE -T "${data_parent}" 2>/dev/null || true)"
if [[ -z "${data_mount_target}" || -z "${data_mount_source}" ]]; then
  printf 'could not resolve data volume for %s\n' "${data_parent}" >&2
  exit 151
fi
if [[ "${data_mount_target}" == "/" && "${PRISM_ALLOW_OS_VOLUME}" != "1" ]]; then
  printf 'PRISM_DATA_ROOT resolves to the OS root volume; mount the 8TB data disk or explicitly authorize PRISM_ALLOW_OS_VOLUME=1\n' >&2
  exit 152
fi
if command -v runuser >/dev/null 2>&1; then
  if ! runuser -u "${PRISM_RUN_USER}" -- test -r "${COMFYUI_DIR}/main.py"; then
    printf 'run user cannot read ComfyUI: %s\n' "${PRISM_RUN_USER}" >&2
    exit 133
  fi
  if ! runuser -u "${PRISM_RUN_USER}" -- test -x "${COMFYUI_PYTHON}"; then
    printf 'run user cannot execute ComfyUI Python: %s\n' "${PRISM_RUN_USER}" >&2
    exit 134
  fi
fi
if command -v ss >/dev/null 2>&1; then
  listening_ports="$(ss -H -ltn 2>/dev/null | awk '{print $4}')"
  for port in \
    "$((COMFYUI_PORT_BASE + 0))" "$((COMFYUI_PORT_BASE + 1))" "$((COMFYUI_PORT_BASE + 2))" "$((COMFYUI_PORT_BASE + 3))" \
    "$((PRISM_WEB_PORT_BASE + 0))" "$((PRISM_WEB_PORT_BASE + 1))" "$((PRISM_WEB_PORT_BASE + 2))" "$((PRISM_WEB_PORT_BASE + 3))"; do
    if printf '%s\n' "${listening_ports}" | grep -Eq ":${port}$"; then
      printf 'required port is already listening: %s\n' "${port}" >&2
      exit 135
    fi
  done
fi

if [[ -e "${PRISM_APP_DIR}" ]]; then
  if [[ ! -f "${PRISM_APP_DIR}/server.js" ]] || [[ ! -f "${PRISM_APP_DIR}/PRISM_WEB_BUILD_ID" ]] || ! grep -Fxq "${PRISM_WEB_BUILD_ID}" "${PRISM_APP_DIR}/PRISM_WEB_BUILD_ID"; then
    printf 'existing PRISM_APP_DIR is incomplete or has an unexpected build id; refusing overwrite: %s\n' "${PRISM_APP_DIR}" >&2
    exit 153
  fi
fi

printf 'check passed: user=%s GPUs=4 node=%s data=%s mount=%s:%s bind=%s ports=%s-%s/%s-%s\n' \
  "${PRISM_RUN_USER}" "${node_version}" "${PRISM_DATA_ROOT}" "${data_mount_source}" \
  "${data_mount_target}" "${PRISM_WEB_BIND}" "${COMFYUI_PORT_BASE}" "$((COMFYUI_PORT_BASE + 3))" "${PRISM_WEB_PORT_BASE}" "$((PRISM_WEB_PORT_BASE + 3))"

if [[ "${MODE}" == "--check" ]]; then
  printf '%s\n' 'CHECK_ONLY_COMPLETE: no files or services were changed'
  exit 0
fi

if [[ "${EUID}" -ne 0 ]]; then
  printf '%s\n' '--apply must run as root or with sudo' >&2
  exit 127
fi

install -d -m 0755 "${CONFIG_ROOT}" "${CONFIG_ROOT}/lanes" "${INSTALL_ROOT}/bin" "${SYSTEMD_ROOT}"
if [[ -e "${CONFIG_ROOT}/global.env" ]]; then
  backup_path="${CONFIG_ROOT}/global.env.bak.$(date +%Y%m%d-%H%M%S)"
  cp -a "${CONFIG_ROOT}/global.env" "${backup_path}"
  printf 'existing global config backed up to %s\n' "${backup_path}"
fi
install -m 0640 -o root -g "${PRISM_RUN_GROUP}" "${CONFIG_FILE}" "${CONFIG_ROOT}/global.env"

for script_path in "${SCRIPT_DIR}"/bin/*.sh; do
  install -m 0755 "${script_path}" "${INSTALL_ROOT}/bin/$(basename "${script_path}")"
done

for lane in 1 2 3 4; do
  array_index="$((lane - 1))"
  gpu_index="${selected_gpu_indexes[$array_index]}"
  gpu_uuid="${selected_gpu_uuids[$array_index]}"
  comfy_port="$((COMFYUI_PORT_BASE + array_index))"
  web_port="$((PRISM_WEB_PORT_BASE + array_index))"
  lane_root="${PRISM_DATA_ROOT}/lane-${lane}"
  lane_config="${CONFIG_ROOT}/lanes/lane-${lane}.env"
  printf '%s\n' \
    "LANE=${lane}" \
    "PHYSICAL_GPU_INDEX=${gpu_index}" \
    "GPU_UUID=${gpu_uuid}" \
    "COMFYUI_PORT=${comfy_port}" \
    "PRISM_WEB_PORT=${web_port}" \
    "LANE_ROOT=${lane_root}" \
    "LANE_INPUT_DIR=${lane_root}/input" \
    "LANE_OUTPUT_DIR=${lane_root}/output" \
    "LANE_TEMP_DIR=${lane_root}/temp" \
    "LANE_USER_DIR=${lane_root}/user" \
    "LANE_ASSET_DIR=${lane_root}/assets" \
    "LANE_LOG_DIR=${lane_root}/logs" \
    "LANE_SETTINGS_PATH=${lane_root}/settings.json" \
    > "${lane_config}"
  chown root:"${PRISM_RUN_GROUP}" "${lane_config}"
  chmod 0640 "${lane_config}"
  install -d -m 0750 -o "${PRISM_RUN_USER}" -g "${PRISM_RUN_GROUP}" \
    "${lane_root}/input" "${lane_root}/output" "${lane_root}/temp" \
    "${lane_root}/user" "${lane_root}/assets" "${lane_root}/logs"
done

if [[ -e "${PRISM_APP_DIR}" && ! -f "${PRISM_APP_DIR}/server.js" ]]; then
  printf 'PRISM_APP_DIR exists but is not a complete standalone runtime: %s\n' "${PRISM_APP_DIR}" >&2
  exit 128
fi
if [[ -e "${PRISM_APP_DIR}" ]]; then
  if [[ ! -f "${PRISM_APP_DIR}/PRISM_WEB_BUILD_ID" ]] || ! grep -Fxq "${PRISM_WEB_BUILD_ID}" "${PRISM_APP_DIR}/PRISM_WEB_BUILD_ID"; then
    printf 'existing PRISM_APP_DIR has an unexpected build id; refusing overwrite: %s\n' "${PRISM_APP_DIR}" >&2
    exit 136
  fi
else
  app_parent="$(dirname -- "${PRISM_APP_DIR}")"
  install -d -m 0755 -o "${PRISM_RUN_USER}" -g "${PRISM_RUN_GROUP}" "${app_parent}"
  app_stage="$(mktemp -d "${app_parent}/.prism-web-stage.XXXXXX")"
  tar -xzf "${PRISM_WEB_ARCHIVE}" -C "${app_stage}" --strip-components=1
  if [[ ! -f "${app_stage}/server.js" ]] || [[ ! -f "${app_stage}/PRISM_WEB_BUILD_ID" ]] || ! grep -Fxq "${PRISM_WEB_BUILD_ID}" "${app_stage}/PRISM_WEB_BUILD_ID"; then
    printf 'staged standalone validation failed; evidence retained at %s\n' "${app_stage}" >&2
    exit 137
  fi
  chown -R "${PRISM_RUN_USER}:${PRISM_RUN_GROUP}" "${app_stage}"
  mv "${app_stage}" "${PRISM_APP_DIR}"
fi
if [[ ! -f "${PRISM_APP_DIR}/server.js" ]]; then
  printf 'standalone extraction did not produce server.js: %s\n' "${PRISM_APP_DIR}" >&2
  exit 129
fi

escape_sed() {
  printf '%s' "$1" | sed 's/[&|]/\\&/g'
}
run_user_escaped="$(escape_sed "${PRISM_RUN_USER}")"
run_group_escaped="$(escape_sed "${PRISM_RUN_GROUP}")"
config_root_escaped="$(escape_sed "${CONFIG_ROOT}")"
install_root_escaped="$(escape_sed "${INSTALL_ROOT}")"
for unit_name in prism-h3-comfy@.service prism-h3-web@.service prism-h3-start-all.service; do
  sed \
    -e "s|__RUN_USER__|${run_user_escaped}|g" \
    -e "s|__RUN_GROUP__|${run_group_escaped}|g" \
    -e "s|__CONFIG_ROOT__|${config_root_escaped}|g" \
    -e "s|__INSTALL_ROOT__|${install_root_escaped}|g" \
    "${SCRIPT_DIR}/systemd/${unit_name}.in" > "${SYSTEMD_ROOT}/${unit_name}"
  chmod 0644 "${SYSTEMD_ROOT}/${unit_name}"
done

systemctl daemon-reload
printf '%s\n' 'LAYOUT_APPLIED_NOT_STARTED: run start-one.sh 1 after reviewing the generated configuration'
