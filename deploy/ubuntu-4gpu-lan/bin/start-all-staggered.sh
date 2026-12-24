#!/usr/bin/env bash
set -Eeuo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
if [[ "${EUID}" -ne 0 ]]; then
  printf 'run as root or with sudo\n' >&2
  exit 90
fi

for lane in 1 2 3 4; do
  if systemctl is-active --quiet "prism-h3-web@${lane}.service"; then
    printf 'lane-%s is already active; health checking only\n' "${lane}"
    "${SCRIPT_DIR}/healthcheck-lane.sh" "${lane}"
    continue
  fi
  printf 'starting lane-%s; no automatic retry will be attempted on failure\n' "${lane}"
  "${SCRIPT_DIR}/start-one.sh" "${lane}"
done

printf '%s\n' 'all four services are healthy; no model task has been submitted by this script'
