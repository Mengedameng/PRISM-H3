"""Adapt Spectrum's output-head calls to the upstream H3 API."""
import ast
import hashlib
from pathlib import Path

root=Path('D:/AI/PRISM-H3-Comfy035-20260915')
p=root/'ComfyUI/custom_nodes/ComfyUI-Spectrum-MiniMax-H3/comfyui_spectrum_h3/minimax_h3.py'
backup=root/'evidence/spectrum-minimax-before.py'
if not backup.exists(): backup.write_bytes(p.read_bytes())
s=backup.read_text(encoding='utf-8')
s=s.replace('import importlib\n','import importlib\nimport inspect\n',1)
s=s.replace('            frame_count=payload.get("frame_count"),','            **({"frame_count": payload.get("frame_count")} if "frame_count" in inspect.signature(module.PackedLayout).parameters else {}),',1)
s=s.replace('    padded_video_shape: tuple[int, int, int]\n','    padded_video_shape: tuple[int, int, int]\n    sample_sigmas: Any = None\n',1)
s=s.replace('        layout=layout,\n        t_emb=t_emb,','        layout=layout,\n        sample_sigmas=transformer_options.get("sample_sigmas"),\n        t_emb=t_emb,',1)
old='''    video_projected, audio_projected = inner.final_layer(
        compact,
        state.t_emb,
        video_segment,
        audio_segment,
    )'''
new='''    head_kwargs = {}
    if "sigma" in inspect.signature(inner.final_layer.forward).parameters:
        head_kwargs = {"sigma": state.sigma_v, "sample_sigmas": state.sample_sigmas,
                       "shifts": (state.shift_v, state.shift_a)}
    video_projected, audio_projected = inner.final_layer(
        compact,
        state.t_emb,
        video_segment,
        audio_segment,
        **head_kwargs,
    )'''
assert s.count(old)==1
s=s.replace(old,new,1)
ast.parse(s)
p.write_text(s,encoding='utf-8')
print('Spectrum adapter SHA256:',hashlib.sha256(p.read_bytes()).hexdigest())
