#!/usr/bin/env bash
set -Eeuo pipefail

if [[ "${EUID}" -ne 0 ]]; then
  printf 'run as root or with sudo\n' >&2
  exit 100
fi

for lane in 4 3 2 1; do
  systemctl stop "prism-h3-web@${lane}.service" 2>/dev/null || true
  systemctl stop "prism-h3-comfy@${lane}.service" 2>/dev/null || true
done
printf '%s\n' 'four PRISM H3 lane services stopped; no data or configuration was deleted'

