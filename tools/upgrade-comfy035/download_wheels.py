"""Download pinned upstream wheels with PyPI SHA-256 verification and resume."""
import concurrent.futures
import hashlib
import json
import subprocess
from pathlib import Path
import requests

ROOT = Path('D:/AI/PRISM-H3-Comfy035-20260915')
PACKAGES = {
    'comfy-kitchen': '0.2.33',
    'comfy-aimdo': '0.5.3',
    'comfyui-frontend-package': '1.51.10',
    'comfyui-workflow-templates': '0.11.57',
    'comfyui-embedded-docs': '0.5.11',
    'comfyui-workflow-templates-core': '0.3.337',
    'comfyui-workflow-templates-json': '0.1.72',
    'comfyui-workflow-templates-media-api': '0.3.84',
    'comfyui-workflow-templates-media-video': '0.3.101',
    'comfyui-workflow-templates-media-image': '0.3.160',
    'comfyui-workflow-templates-media-other': '0.3.229',
    'comfyui-workflow-templates-media-assets-01': '0.1.43',
}

def fetch(item):
    name, version = item
    response = requests.get(f'https://pypi.org/pypi/{name}/{version}/json', timeout=30)
    response.raise_for_status()
    metadata = response.json()
    suffix = {'comfy-aimdo': 'cp39-abi3-win_amd64.whl', 'comfy-kitchen': 'cp312-abi3-win_amd64.whl'}.get(name, 'py3-none-any.whl')
    wheel = next(x for x in metadata['urls'] if x['filename'].endswith(suffix))
    target = ROOT / 'wheels' / wheel['filename']
    partial = target.with_suffix('.whl.partial')
    if not target.exists():
        print(f"Downloading {name}: {wheel['size'] / 1048576:.1f} MiB", flush=True)
        with (ROOT / 'evidence' / f'download-{name}.log').open('a') as log:
            subprocess.run(['curl.exe', '-L', '--fail', '--connect-timeout', '20', '--max-time', '900',
                            '--speed-time', '40', '--speed-limit', '1024', '-C', '-', wheel['url'].replace('https://files.pythonhosted.org/', 'https://pypi.tuna.tsinghua.edu.cn/'), '-o', str(partial)],
                           stdout=log, stderr=log, check=True)
        assert hashlib.sha256(partial.read_bytes()).hexdigest() == wheel['digests']['sha256']
        partial.rename(target)
    assert hashlib.sha256(target.read_bytes()).hexdigest() == wheel['digests']['sha256']
    result = {'name': name, 'version': version, 'filename': target.name, 'bytes': target.stat().st_size,
              'sha256': wheel['digests']['sha256'], 'url': wheel['url']}
    (ROOT / 'evidence' / f'wheel-{name}.json').write_text(json.dumps(result, indent=2))
    print(f'Verified {target.name}', flush=True)
    return result

with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
    results = list(pool.map(fetch, PACKAGES.items()))
(ROOT / 'evidence/wheels.json').write_text(json.dumps(results, indent=2))
