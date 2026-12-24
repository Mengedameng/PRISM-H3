#!/usr/bin/env bash
set -Eeuo pipefail

COMFY_DIR_ARG="${1:-}"
PYTHON_ARG="${2:-}"

section() {
  printf '\n===== %s =====\n' "$1"
}

run_if_available() {
  local command_name="$1"
  shift
  if command -v "${command_name}" >/dev/null 2>&1; then
    "$@" || true
  else
    printf 'missing command: %s\n' "${command_name}"
  fi
}

section "identity and time"
date --iso-8601=seconds 2>/dev/null || date
id
hostname

section "operating system"
if [[ -r /etc/os-release ]]; then
  sed -n '1,20p' /etc/os-release
fi
uname -a

section "cpu and memory"
run_if_available lscpu lscpu
run_if_available free free -h
printf 'swap devices:\n'
run_if_available swapon swapon --show

section "storage"
run_if_available lsblk lsblk -e 7 -o NAME,TYPE,SIZE,FSTYPE,FSAVAIL,MOUNTPOINTS,MODEL
df -hT

section "nvidia"
if command -v nvidia-smi >/dev/null 2>&1; then
  nvidia-smi -L || true
  nvidia-smi --query-gpu=index,uuid,name,memory.total,memory.used,driver_version,pstate,temperature.gpu --format=csv,noheader || true
  nvidia-smi topo -m || true
  printf '\nactive compute processes:\n'
  nvidia-smi --query-compute-apps=gpu_uuid,pid,process_name,used_memory --format=csv,noheader || true
else
  printf 'nvidia-smi not found\n'
fi

section "runtime commands"
for command_name in node npm python3 git curl tar systemctl ss; do
  if command -v "${command_name}" >/dev/null 2>&1; then
    printf '%-12s %s\n' "${command_name}" "$(command -v "${command_name}")"
  else
    printf '%-12s missing\n' "${command_name}"
  fi
done
if command -v node >/dev/null 2>&1; then node --version || true; fi
if command -v python3 >/dev/null 2>&1; then python3 --version || true; fi

section "listening ports relevant to deployment"
if command -v ss >/dev/null 2>&1; then
  ss -ltnp 2>/dev/null | awk 'NR == 1 || $4 ~ /:(3000|3001|3002|3003|3004|8188|8288|8289|8290|8291)$/' || true
fi

section "known ComfyUI candidates"
shopt -s nullglob
for candidate in \
  /workspace/ComfyUI \
  /workspace/ComfyUI/ComfyUI \
  /opt/ComfyUI \
  /opt/ComfyUI/ComfyUI \
  /opt/comfyui \
  /opt/comfyui/ComfyUI \
  /data/ComfyUI \
  /data/ComfyUI/ComfyUI \
  /mnt/data/ComfyUI \
  /mnt/data/ComfyUI/ComfyUI \
  /home/*/ComfyUI \
  /home/*/ComfyUI/ComfyUI; do
  if [[ -f "${candidate}/main.py" ]]; then
    printf '%s\n' "${candidate}"
  fi
done
shopt -u nullglob

if [[ -n "${COMFY_DIR_ARG}" || -n "${PYTHON_ARG}" ]]; then
  section "provided H3 runtime"
  if [[ -z "${COMFY_DIR_ARG}" || ! -f "${COMFY_DIR_ARG}/main.py" ]]; then
    printf 'invalid ComfyUI directory: %s\n' "${COMFY_DIR_ARG:-<empty>}"
  else
    printf 'ComfyUI directory: %s\n' "${COMFY_DIR_ARG}"
    if grep -R --include='*.py' -m 1 -q -- '--user-directory' "${COMFY_DIR_ARG}" 2>/dev/null; then
      printf '%s\n' 'ComfyUI user-directory option: found in source'
    else
      printf '%s\n' 'ComfyUI user-directory option: not found in source; four-process isolation requires review'
    fi
  fi

  if [[ -z "${PYTHON_ARG}" || ! -x "${PYTHON_ARG}" ]]; then
    printf 'invalid Python executable: %s\n' "${PYTHON_ARG:-<empty>}"
  else
    "${PYTHON_ARG}" - <<'PY'
import json
try:
    import torch
    payload = {
        "python_ok": True,
        "torch": torch.__version__,
        "torch_cuda": torch.version.cuda,
        "cuda_available": torch.cuda.is_available(),
        "device_count": torch.cuda.device_count(),
        "devices": [torch.cuda.get_device_name(i) for i in range(torch.cuda.device_count())],
    }
except Exception as exc:
    payload = {"python_ok": True, "torch_probe_error": repr(exc)}
print(json.dumps(payload, ensure_ascii=False))
PY
  fi
fi

section "existing services and processes"
if command -v systemctl >/dev/null 2>&1; then
  systemctl list-unit-files --type=service --no-pager 2>/dev/null | grep -Ei 'comfy|prism|h3' || true
fi
pgrep -af '(^|/)(python|python3|node).*?(main\.py|server\.js)' 2>/dev/null || true

section "preflight boundary"
printf '%s\n' 'READ_ONLY_PREFLIGHT_COMPLETE'
printf '%s\n' 'No package was installed, no service was stopped, and no model task was submitted.'
