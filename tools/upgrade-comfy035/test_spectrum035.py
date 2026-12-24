"""CPU equivalence check against the real 0.35 H3 output head, without model files."""
import sys
from pathlib import Path
import torch
import comfy.cli_args
comfy.cli_args.args.cpu=True
from comfy.ldm.minimax.model import MiniMaxH3Model, PackedLayout
sys.path.insert(0,str(Path('D:/AI/PRISM-H3-Comfy035-20260915/ComfyUI/custom_nodes/ComfyUI-Spectrum-MiniMax-H3')))
from comfyui_spectrum_h3.minimax_h3 import _prepare_output_state, _execute_forecast, _resolve_layout, target_segments

torch.manual_seed(3)
model=MiniMaxH3Model(hidden_size=8,num_layers=1,token_refiner_num_layers=1,num_attention_heads=1,
    attention_head_dim=8,ffn_hidden_size=16,latents_dim=2,audio_latents_dim=2,patch_size=(1,2,2),
    text_dim=8,timestep_input_dim=4,time_embed_hidden_size=8,time_embed_dim=4,rope_inv_freq_len=1,
    dtype=torch.float32,device=torch.device('cpu'),operations=torch.nn)
class Block(torch.nn.Module):
    def forward(self,x,t_emb,mod_segments,rope_freqs,transformer_options=None,attention=None):
        return x+t_emb[0].mean().to(x.dtype)*0.01
model.blocks[0]=Block()
x=[torch.randn(1,2,1,4,4),torch.randn(1,2,2,3)]
context=torch.randn(1,2,8)
layout=PackedLayout(2,1,4,4,3)
payload={'layout':layout,'seed':5}
captured=[]
def capture(args,callbacks):
    out=callbacks['original_block'](args)
    (aa,_),(_,vb)=target_segments(layout)
    captured.append(out['img'][aa:vb].unsqueeze(0).clone())
    return out
options={'patches_replace':{'dit':{('double_block',0):capture}},'sample_sigmas':torch.tensor([1.,0.5,0.])}
with torch.no_grad():
    for timestep in [800.,500.,100.]:
        ts=torch.tensor([timestep])
        expected=model._forward(x,ts,context,options,minimax_payload=payload)
        state=_prepare_output_state(model,*x,ts,context,options,payload,layout)
        assert state.sample_sigmas is options['sample_sigmas']
        actual=_execute_forecast(model,captured[-1],state,*x)
        for a,b in zip(expected,actual):torch.testing.assert_close(a,b,rtol=0,atol=0)
    resolved=_resolve_layout(model,context,*x,{'frame_count':56})
    assert resolved.signature==layout.signature
print('PASS: 3 real upstream output-head equivalence cases, sigma schedule propagation, layout API adaptation (CPU only)')
