import hashlib,json,shutil
from pathlib import Path
repo=Path('E:/ChatGPT/minimax')
pm=repo/'.ai-pm'
evidence=Path('D:/AI/PRISM-H3-Comfy035-20260915/evidence')
out=repo/'deliverables/PRISM-H3_ComfyUI-0.35.0_升级候选_2026-09-15'
session='.ai-pm/sessions/2026-09-15-comfy035-upgrade.md'
archive=json.loads((evidence/'archive-verification.json').read_text())
backup=evidence/'ledgers-before';backup.mkdir(exist_ok=True)
names=['CURRENT_RELEASE_POINTERS.json','CURRENT_RELEASE_POINTERS.md','PROJECT_STATE.md','TEST_LOG.md','CAPABILITY_MATRIX.md','CHANGELOG.md','USER_ISSUE_LOG.md']
for name in names:
    if not (backup/name).exists():shutil.copy2(pm/name,backup/name)
def artifact(p,label):
    return dict(label=label,path_type='absolute',path=str(p),size_bytes=p.stat().st_size,sha256=hashlib.sha256(p.read_bytes()).hexdigest().upper())
p=pm/'CURRENT_RELEASE_POINTERS.json'
m=json.loads(p.read_text(encoding='utf-8-sig'))
m['updated_at']='2026-09-15T16:20:00+08:00'
m['baseline']['verification']={'npm_test':'83/83 passed','standalone':'passed on isolated localhost'}
for lane in m['lanes']:
    if lane['id']=='source_mainline':
        lane['validation_level']='83/83 tests and production/standalone passed; TE UI/workflow removed; historical records remain readable'
        lane['evidence_paths'].append(session)
    elif lane['id']=='local_installed':
        lane.update(version='0.4.47+comfy0.35.0',status='current_local_install',validation_level='9063 installed file hashes verified; formal ComfyUI 0.35.0 API and client HTTP 200; Spectrum/Turbo present, TE absent; seven client JSON files unchanged; three isolated short generation routes passed')
        lane['evidence_paths'].append(session)
        core=Path('E:/AI/ComfyUI-H3/ComfyUI');client=Path('E:/Apps/PRISM H3 控制台')
        lane['artifacts']=[artifact(client/'PRISM H3 控制台.exe','installed executable'),artifact(client/'resources/app.asar','installed Electron shell'),artifact(core/'comfyui_version.py','installed ComfyUI version'),artifact(core/'comfy/ldm/minimax/model.py','installed official H3 core'),artifact(core/'custom_nodes/ComfyUI-Spectrum-MiniMax-H3/comfyui_spectrum_h3/minimax_h3.py','installed Spectrum adapter'),artifact(client/'resources/docs/PRISM-H3-控制台操作手册.pdf','installed manual')]
        for page in sorted((client/'resources/app-dist/client/_next/static/chunks').glob('page-*.js')):
            lane['artifacts'].append(artifact(page,'installed client page'))
    elif lane['id']=='frontend_candidate':
        lane.update(version='0.4.47+comfy0.35.0',status='validated_delta_installed_locally',path=out.relative_to(repo).as_posix(),validation_level='Hash-locked delta installed locally; 83 tests, isolated generation and formal startup checks passed; not a full installer')
        lane['evidence_paths']=[session]
        lane['artifacts']=[artifact(out/'manifest.json','upgrade manifest'),artifact(out/'Apply-Upgrade.ps1','verified upgrade and rollback script'),artifact(out.with_suffix('.zip'),'verified upgrade ZIP')]
    elif lane['id'] in ['windows_directory_package','unified_windows_delivery','windows_client_delivery']:
        lane['status']='retained_previous_delivery'
        lane['validation_level']+='; retained prior delivery, does not include the 2026-09-15 ComfyUI 0.35.0 upgrade'
p.write_text(json.dumps(m,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
p=pm/'CURRENT_RELEASE_POINTERS.md'
text=p.read_text(encoding='utf-8-sig').replace('最后核对：2026-09-08（Unified v29）','最后核对：2026-09-15（本机 ComfyUI 0.35.0 与增量升级包）')
lines=text.splitlines()
for i,line in enumerate(lines):
    if line.startswith('| 前端源码主线 |'):lines[i]='| 前端源码主线 | `0.4.47` | 项目根目录 | TE 界面与工作流已移除；83/83、构建及 standalone 通过 |'
    elif line.startswith('| Windows 前端当前候选 |'):lines[i]=f'| Windows 前端当前候选 | `0.4.47 + ComfyUI 0.35.0` | `{out.relative_to(repo).as_posix()}/` | 严格旧哈希匹配的增量升级包，已安装本机；ZIP 152 MiB；不是完整新装包 |'
    elif line.startswith('| 本机正式安装前端 |'):lines[i]='| 本机正式安装前端 | `0.4.47 + ComfyUI 0.35.0` | `E:\\Apps\\PRISM H3 控制台` | 9063 文件哈希、正式 8188 启动、页面 HTTP 200、用户 JSON 保留通过；原生/Spectrum/Turbo 隔离短测通过 |'
    elif line.startswith('| Windows 当前目录包 |') or line.startswith('| Windows 客户端交付候选 |') or line.startswith('| Unified Windows 安装器候选 |'):
        lines[i]=line[:-1]+' **此前交付原件，未包含本次 0.35.0 升级。** |'
p.write_text('\n'.join(lines)+'\n',encoding='utf-8')
entry='2026-09-15：本机 ComfyUI 0.31.1→0.35.0 升级完成，控制台 0.4.47 同步移除 TE 功能；原生/Spectrum/Turbo 隔离短测成功，Spectrum 新输出层参数已适配，正式启动与 9063 项安装哈希通过，7 项用户 JSON 不变。增量 ZIP 159630607 字节，SHA256 `'+archive['zip_sha256']+'`；旧 Unified v29 保留，其他机器基线与长视频/8GB 待验证。详见 sessions/2026-09-15-comfy035-upgrade.md。'
p=pm/'PROJECT_STATE.md';text=p.read_text(encoding='utf-8-sig').replace('> 最后更新：2026-09-08','> 最后更新：2026-09-15');text=text.replace('## 当前一句话状态\n','## 当前一句话状态\n\n- '+entry+'\n',1);p.write_text(text,encoding='utf-8')
entries={
'TEST_LOG.md':'## T-20260915-COMFY035\n\n'+entry+'\n\nSpectrum 首次真实测试因 FinalLayer 缺少 sigma/sample_sigmas/shifts 失败；适配后 CPU 三组等价检查通过，经用户再次授权只补跑一次 Spectrum、成功后一次 Turbo。正式初次启动遇旧 dist-info 空目录引起模板旧路径错误，修复空目录处理并通过含嵌套目录的 PS5.1 升级/回滚夹具。正式再次启动通过，未再次生成。全部原日志保留于本机隔离 evidence 目录。',
'CAPABILITY_MATRIX.md':'## 2026-09-15 能力更新：ComfyUI 0.35.0\n\n本机核心已升级；TE 功能从界面、生成图和活动后端移除，历史兼容字段保留。12GB 机器 T2VA 864×480 56 帧原生/Spectrum 10 步与 Turbo 6 步通过。正式节点识别与安装哈希通过。长视频、8GB、其他参考模式未在本轮生成验证；不将单次整卡显存采样解释为稳定节省。详见 sessions/2026-09-15-comfy035-upgrade.md。',
'CHANGELOG.md':'## 2026-09-15 本机 ComfyUI 0.35.0 增量升级\n\n'+entry,
'USER_ISSUE_LOG.md':'## CASE-20260915-COMFY035\n\n需求：升级内置 ComfyUI 并移除 TE 加速。实际原版 0.31.1。隔离测试识别并修复 Spectrum 新输出层接口不兼容；失败后按用户明确授权重试一次并继续 Turbo。正式安装首次启动的旧元数据空目录问题已从日志和 importlib.metadata 的 None 版本确认，处理后版本、节点、页面与数据保留通过。本机闭环完成；通用安装器与其他机器不在本轮验收结论内。参见 sessions/2026-09-15-comfy035-upgrade.md。'
}
for name,body in entries.items():
    with (pm/name).open('a',encoding='utf-8') as f:f.write('\n\n'+body+'\n')
print('Release pointers and project ledgers updated')
