import hashlib,json,zipfile
from pathlib import Path
repo=Path('E:/ChatGPT/minimax')
out=repo/'deliverables/PRISM-H3_ComfyUI-0.35.0_升级候选_2026-09-15'
evidence=Path('D:/AI/PRISM-H3-Comfy035-20260915/evidence')
roots={'core':Path('E:/AI/ComfyUI-H3/ComfyUI'),'runtime':Path('E:/AI/ComfyUI-H3/python_embeded'),'frontend':Path('E:/Apps/PRISM H3 控制台/resources/app-dist'),'manual':Path('E:/Apps/PRISM H3 控制台/resources/docs')}
def sha(p):
    h=hashlib.sha256()
    with p.open('rb') as f:
        for b in iter(lambda:f.read(4*1024*1024),b''):h.update(b)
    return h.hexdigest().upper()
m=json.loads((out/'manifest.json').read_text(encoding='utf-8-sig'))
for f in m['files']:
    p=roots[f['scope']]/f['path']
    assert (sha(p) if p.is_file() else None)==f['sha256'],str(p)
assert not (roots['core']/'custom_nodes/TE-Speed-MiniMaxH3-OSS').exists()
api=json.loads((evidence/'installed-api.json').read_text(encoding='utf-8-sig'))
assert api['version']=='0.35.0' and api['spectrum'] and api['turbo'] and not api['tePresent']
users=json.loads((evidence/'client-user-after.json').read_text(encoding='utf-8-sig'))
assert all(f['Unchanged'] for f in users)
result={'installed_files_verified':len(m['files']),'core_version':api['version'],'spectrum':True,'turbo':True,'te':False,'client_json_unchanged':len(users),'formal_generation_submitted':False,'isolated_generation_cases':['candidate035','spectrum035_fixed','turbo035'],'updater_regression':'updater-fixture-v04 passed including nested metadata directories'}
(out/'installed-verification.json').write_text(json.dumps(result,indent=2),encoding='utf-8')
(evidence/'installed-verification.json').write_text(json.dumps(result,indent=2),encoding='utf-8')
files=sorted(p for p in out.rglob('*') if p.is_file() and p.name!='SHA256SUMS.txt')
(out/'SHA256SUMS.txt').write_text('\n'.join(sha(p)+' *'+p.relative_to(out).as_posix() for p in files)+'\n',encoding='utf-8')
archive=out.with_suffix('.zip')
if archive.exists():raise SystemExit('Archive exists; refusing overwrite')
with zipfile.ZipFile(archive,'w',zipfile.ZIP_DEFLATED,compresslevel=6) as z:
    for p in sorted(out.rglob('*')):
        if p.is_file():z.write(p,p.relative_to(out).as_posix())
with zipfile.ZipFile(archive) as z:
    assert z.testzip() is None
    for i in z.infolist():
        assert hashlib.sha256(z.read(i)).hexdigest().upper()==sha(out/i.filename),i.filename
result.update(zip_bytes=archive.stat().st_size,zip_sha256=sha(archive))
(evidence/'archive-verification.json').write_text(json.dumps(result,indent=2),encoding='utf-8')
print(json.dumps(result),flush=True)
