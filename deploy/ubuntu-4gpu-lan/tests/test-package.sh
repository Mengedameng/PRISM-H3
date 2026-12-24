#!/usr/bin/env bash
set -Eeuo pipefail

PACKAGE_ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
BASH_BIN="${BASH_BIN:-bash}"

for script_path in \
  "${PACKAGE_ROOT}"/*.sh \
  "${PACKAGE_ROOT}"/bin/*.sh; do
  "${BASH_BIN}" -n "${script_path}"
done

for unit_path in "${PACKAGE_ROOT}"/systemd/*.service.in; do
  grep -q '__INSTALL_ROOT__' "${unit_path}"
  grep -q '__CONFIG_ROOT__' "${unit_path}"
done
grep -q '__RUN_USER__' "${PACKAGE_ROOT}/systemd/prism-h3-comfy@.service.in"
grep -q '__RUN_USER__' "${PACKAGE_ROOT}/systemd/prism-h3-web@.service.in"

grep -q 'PRISM_WEB_BIND=127.0.0.1' "${PACKAGE_ROOT}/site.env.example"
grep -q 'COMFYUI_PORT_BASE=8288' "${PACKAGE_ROOT}/site.env.example"
grep -q 'PRISM_WEB_PORT_BASE=3001' "${PACKAGE_ROOT}/site.env.example"
grep -q 'PRISM_GPU_INDEXES=0,1,2,3' "${PACKAGE_ROOT}/site.env.example"
grep -q 'PRISM_ALLOW_OS_VOLUME=0' "${PACKAGE_ROOT}/site.env.example"
grep -q 'PRISM_WEB_BUILD_ID=prism-h3-web-0.4.47-20260825-locked-candidate' "${PACKAGE_ROOT}/site.env.example"
grep -q 'Restart=no' "${PACKAGE_ROOT}/systemd/prism-h3-comfy@.service.in"
grep -q 'Restart=no' "${PACKAGE_ROOT}/systemd/prism-h3-web@.service.in"
grep -q 'ExecStart=__INSTALL_ROOT__/bin/start-all-staggered.sh' "${PACKAGE_ROOT}/systemd/prism-h3-start-all.service.in"
grep -q 'TimeoutStartSec=infinity' "${PACKAGE_ROOT}/systemd/prism-h3-start-all.service.in"
grep -q 'target GPU is already running compute processes' "${PACKAGE_ROOT}/bin/start-one.sh"
grep -q -- '--listen 127.0.0.1' "${PACKAGE_ROOT}/bin/start-comfy-lane.sh"
grep -q -- '--user-directory' "${PACKAGE_ROOT}/bin/start-comfy-lane.sh"
if grep -q -- '--wildcards' "${PACKAGE_ROOT}/install-layout.sh"; then
  printf '%s\n' 'install-layout must not depend on GNU tar --wildcards' >&2
  exit 1
fi

render_root="$(mktemp -d)"
cleanup() {
  rm -rf -- "${render_root}"
}
trap cleanup EXIT
for unit_path in "${PACKAGE_ROOT}"/systemd/*.service.in; do
  rendered_unit="${render_root}/$(basename "${unit_path}" .in)"
  sed \
    -e 's|__RUN_USER__|fixture|g' \
    -e 's|__RUN_GROUP__|fixture|g' \
    -e 's|__CONFIG_ROOT__|/etc/prism-h3|g' \
    -e 's|__INSTALL_ROOT__|/opt/prism-h3-lanes|g' \
    "${unit_path}" > "${rendered_unit}"
  if grep -q '__[A-Z_][A-Z_]*__' "${rendered_unit}"; then
    printf 'unresolved systemd placeholder: %s\n' "${rendered_unit}" >&2
    exit 1
  fi
done

printf '%s\n' 'ubuntu-4gpu-lan package structure passed'
