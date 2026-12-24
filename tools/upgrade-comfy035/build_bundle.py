"""Build a hash-locked delta against the inspected local installation."""
import hashlib
import json
import shutil
from pathlib import Path

REPO=Path('E:/ChatGPT/minimax')
STAGE=Path('D:/AI/PRISM-H3-Comfy035-20260915')
OLD=Path('E:/AI/ComfyUI-H3')
CLIENT=Path('E:/Apps/PRISM H3 控制台')
OUT=REPO/'deliverables/PRISM-H3_ComfyUI-0.35.0_升级候选_2026-09-15'
OUT.mkdir(exist_ok=True)
CORE_DIRS=['alembic_db','api_server','app','blueprints','comfy','comfy_api','comfy_api_nodes','comfy_config','comfy_execution','comfy_extras','middleware','utils']
def digest(p):
    if not p.is_file(): return None
    h=hashlib.sha256()
    with p.open('rb') as f:
        for chunk in iter(lambda:f.read(4*1024*1024),b''): h.update(chunk)
    return h.hexdigest().upper()
def files(root):
    return {p.relative_to(root).as_posix():p for p in root.rglob('*') if p.is_file() and '__pycache__' not in p.parts and p.suffix!='.pyc'}
changes=[]
def compare(scope,new,old,selected=None):
    a=files(new);b=files(old)
    for rel in sorted(set(a)|set(b)):
        if selected and not selected(rel): continue
        ah=digest(a[rel]) if rel in a else None
        bh=digest(b[rel]) if rel in b else None
        if ah==bh: continue
        entry={'scope':scope,'path':rel,'sha256':ah,'old_sha256':bh,'bytes':a[rel].stat().st_size if rel in a else 0}
        changes.append(entry)
        if ah:
            dest=OUT/'payload'/scope/rel;dest.parent.mkdir(parents=True,exist_ok=True)
            shutil.copy2(a[rel],dest)
def core_selected(rel):
    return rel=='custom_nodes/ComfyUI-Spectrum-MiniMax-H3/comfyui_spectrum_h3/minimax_h3.py' or rel.split('/')[0] in CORE_DIRS or ('/' not in rel and (STAGE/'ComfyUI'/rel).is_file() and (rel.endswith('.py') or rel in ['requirements.txt','pyproject.toml','alembic.ini','LICENSE']))
compare('core',STAGE/'ComfyUI',OLD/'ComfyUI',core_selected)
compare('runtime',STAGE/'python_embeded',OLD/'python_embeded')
compare('frontend',REPO/'dist',CLIENT/'resources/app-dist')
manual=REPO/'docs/manual/PRISM-H3-控制台操作手册-v0.4.47.pdf'
rel='PRISM-H3-控制台操作手册.pdf'
dest=OUT/'payload/manual'/rel;dest.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(manual,dest)
changes.append({'scope':'manual','path':rel,'sha256':digest(manual),'old_sha256':digest(CLIENT/'resources/docs'/rel),'bytes':manual.stat().st_size})
manifest={'schema':1,'id':'PRISM-H3-Comfy035-20260915','source_core':'0.31.1','target_core':'0.35.0','client_version':'0.4.47','files':changes}
(OUT/'manifest.json').write_text(json.dumps(manifest,ensure_ascii=False,indent=2),encoding='utf-8-sig')
print(json.dumps({'files':len(changes),'payload_bytes':sum(x['bytes'] for x in changes),'by_scope':{k:sum(x['bytes'] for x in changes if x['scope']==k) for k in ['core','runtime','frontend','manual']}}))
