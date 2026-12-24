#!/usr/bin/env bash
set -Eeuo pipefail

web_port="${PRISM_WEB_PORT:-3000}"
curl --fail --silent --show-error "http://127.0.0.1:${web_port}/api/status" \
  | grep -q '"online":true'
