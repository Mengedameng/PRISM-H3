import hashlib
import json
import shutil
from pathlib import Path

repo=Path('E:/ChatGPT/minimax')
stage=Path('D:/AI/PRISM-H3-Comfy035-20260915')
out=repo/'deliverables/PRISM-H3_ComfyUI-0.35.0_升级候选_2026-09-15'
def digest(p): return hashlib.sha256(p.read_bytes()).hexdigest().upper()
manifest=json.loads((out/'manifest.json').read_text(encoding='utf-8-sig'))
rel='custom_nodes/ComfyUI-Spectrum-MiniMax-H3/comfyui_spectrum_h3/minimax_h3.py'
new=stage/'ComfyUI'/rel
old=Path('E:/AI/ComfyUI-H3/ComfyUI')/rel
manifest['files']=[f for f in manifest['files'] if not(f['scope']=='core' and f['path']==rel)]
manifest['files'].append(dict(scope='core',path=rel,sha256=digest(new),old_sha256=digest(old),bytes=new.stat().st_size))
dest=out/'payload/core'/rel
dest.parent.mkdir(parents=True,exist_ok=True)
shutil.copy2(new,dest)
(out/'manifest.json').write_text(json.dumps(manifest,ensure_ascii=False,indent=2),encoding='utf-8-sig')
shutil.copy2(repo/'tools/upgrade-comfy035/Apply-Upgrade.ps1',out/'Apply-Upgrade.ps1')
results=[]
for case in ['baseline031','candidate035','spectrum035','spectrum035_fixed','turbo035']:
    p=stage/'evidence'/f'generation-{case}.json'
    r=json.loads(p.read_text(encoding='utf-8'))
    results.append({k:r[k] for k in ['case','state','elapsed_seconds','peak_device_vram_mib']})
assert all(r['state']=='success' for r in results if r['case']!='spectrum035')
(out/'validation.json').write_text(json.dumps(dict(state='approved',manifest_sha256=digest(out/'manifest.json'),tests=results,scope='RTX 4070 Ti 12GB, T2VA 864x480 56 frames; native/Spectrum 10 steps and Turbo 6 steps; not a long-video or 8GB qualification'),ensure_ascii=False,indent=2),encoding='utf-8-sig')
print(len(manifest['files']),sum(f['bytes'] for f in manifest['files']))
