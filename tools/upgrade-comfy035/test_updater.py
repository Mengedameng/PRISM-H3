"""Exercise the real updater on a disposable miniature installation."""
import hashlib
import json
import shutil
import subprocess
from pathlib import Path

root=Path('D:/AI/PRISM-H3-Comfy035-20260915/evidence/updater-fixture-v04')
if root.exists(): raise SystemExit('Fixture exists; preserve it and select a new fixture for additional tests')
backend=root/'backend';client=root/'client';bundle=root/'bundle';backup=root/'backup'
for p in [backend/'ComfyUI/user',backend/'python_embeded',client/'resources/app-dist',client/'resources/docs',bundle/'payload/core',bundle/'payload/runtime']:
    p.mkdir(parents=True,exist_ok=True)
shutil.copy2('E:/ChatGPT/minimax/tools/upgrade-comfy035/Apply-Upgrade.ps1',bundle/'Apply-Upgrade.ps1')
def sha(s): return hashlib.sha256(s.encode()).hexdigest().upper()
(backend/'ComfyUI/a.txt').write_text('old')
(backend/'ComfyUI/removed.txt').write_text('remove')
(backend/'ComfyUI/user/sentinel').write_text('user-data')
te=backend/'ComfyUI/custom_nodes/TE-Speed-MiniMaxH3-OSS';te.mkdir(parents=True);(te/'nodes.py').write_text('old-node')
(bundle/'payload/core/a.txt').write_text('new')
(bundle/'payload/runtime/new.txt').write_text('dependency')
(backend/'python_embeded/old-1.dist-info').mkdir()
(backend/'python_embeded/old-1.dist-info/METADATA').write_text('old metadata')
(backend/'python_embeded/old-1.dist-info/licenses').mkdir()
(backend/'python_embeded/old-1.dist-info/licenses/LICENSE').write_text('license')
files=[{'scope':'core','path':'a.txt','old_sha256':sha('old'),'sha256':sha('new')},
 {'scope':'core','path':'removed.txt','old_sha256':sha('remove'),'sha256':None},
 {'scope':'runtime','path':'new.txt','old_sha256':None,'sha256':sha('dependency')}]
files.append({'scope':'runtime','path':'old-1.dist-info/METADATA','old_sha256':sha('old metadata'),'sha256':None})
files.append({'scope':'runtime','path':'old-1.dist-info/licenses/LICENSE','old_sha256':sha('license'),'sha256':None})
manifest={'schema':1,'id':'updater-fixture','files':files}
(bundle/'manifest.json').write_text(json.dumps(manifest),encoding='utf-8-sig')
(bundle/'validation.json').write_text(json.dumps({'state':'approved','manifest_sha256':hashlib.sha256((bundle/'manifest.json').read_bytes()).hexdigest().upper()}))
def run(mode,expect=0):
    r=subprocess.run(['C:/Windows/System32/WindowsPowerShell/v1.0/powershell.exe','-NoProfile','-ExecutionPolicy','Bypass','-File',str(bundle/'Apply-Upgrade.ps1'),'-BackendRoot',str(backend),'-ClientRoot',str(client),'-Mode',mode,'-BackupRoot',str(backup)],capture_output=True,text=True)
    with (root/'test.log').open('a') as f:f.write(mode+'\n'+r.stdout+r.stderr+'\n')
    assert (r.returncode==0)==(expect==0),r.stdout+r.stderr
run('Check')
(bundle/'payload/core/a.txt').write_text('corrupt')
run('Apply',1)
assert (backend/'ComfyUI/a.txt').read_text()=='old' and not backup.exists()
(bundle/'payload/core/a.txt').write_text('new')
run('Apply')
assert (backend/'ComfyUI/a.txt').read_text()=='new'
assert not (backend/'ComfyUI/removed.txt').exists() and not te.exists()
assert (backend/'python_embeded/new.txt').read_text()=='dependency'
assert not (backend/'python_embeded/old-1.dist-info').exists()
(backend/'ComfyUI/a.txt').write_text('later-edit')
run('Rollback',1)
assert (backend/'ComfyUI/a.txt').read_text()=='later-edit'
(backend/'ComfyUI/a.txt').write_text('new')
run('Rollback')
assert (backend/'ComfyUI/a.txt').read_text()=='old'
assert (backend/'ComfyUI/removed.txt').read_text()=='remove'
assert not (backend/'python_embeded/new.txt').exists()
assert (backend/'python_embeded/old-1.dist-info/METADATA').read_text()=='old metadata'
assert (te/'nodes.py').read_text()=='old-node'
assert (backend/'ComfyUI/user/sentinel').read_text()=='user-data'
assert (backup/'user-after-upgrade/sentinel').read_text()=='user-data'
print('PASS: preflight, corrupt-payload protection, apply, changed-file rollback guard, complete rollback and user preservation')
