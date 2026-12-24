#!/usr/bin/env bash
set -Eeuo pipefail

PRISM_CONFIG_ROOT="${PRISM_CONFIG_ROOT:-/etc/prism-h3}"
PRISM_GLOBAL_CONFIG="${PRISM_GLOBAL_CONFIG:-${PRISM_CONFIG_ROOT}/global.env}"

load_global_config() {
  if [[ ! -r "${PRISM_GLOBAL_CONFIG}" ]]; then
    printf 'missing global config: %s\n' "${PRISM_GLOBAL_CONFIG}" >&2
    exit 40
  fi
  # shellcheck disable=SC1090
  source "${PRISM_GLOBAL_CONFIG}"
}

validate_lane() {
  local lane="${1:-}"
  if [[ ! "${lane}" =~ ^[1-4]$ ]]; then
    printf 'lane must be 1, 2, 3, or 4; received: %s\n' "${lane:-<empty>}" >&2
    exit 41
  fi
}

load_lane_config() {
  local lane="$1"
  validate_lane "${lane}"
  load_global_config
  local lane_config="${PRISM_CONFIG_ROOT}/lanes/lane-${lane}.env"
  if [[ ! -r "${lane_config}" ]]; then
    printf 'missing lane config: %s\n' "${lane_config}" >&2
    exit 42
  fi
  # shellcheck disable=SC1090
  source "${lane_config}"
}

wait_for_url() {
  local url="$1"
  local timeout_seconds="$2"
  local label="$3"
  local attempt
  for ((attempt=1; attempt<=timeout_seconds; attempt++)); do
    if curl --fail --silent --show-error "${url}" >/dev/null 2>&1; then
      return 0
    fi
    sleep 1
  done
  printf '%s did not become ready within %s seconds: %s\n' "${label}" "${timeout_seconds}" "${url}" >&2
  return 1
}

