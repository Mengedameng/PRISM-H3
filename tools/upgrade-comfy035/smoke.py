"""One recorded H3 smoke submission per named case; never retries generation."""
import argparse
import json
import subprocess
import time
from pathlib import Path
import requests

parser = argparse.ArgumentParser()
parser.add_argument('case')
parser.add_argument('--port', type=int, required=True)
parser.add_argument('--acceleration', choices=['native','spectrum','turbo'], default='native')
args = parser.parse_args()
root = Path('D:/AI/PRISM-H3-Comfy035-20260915/evidence')
record = root / f'generation-{args.case}.json'
if record.exists():
    raise SystemExit('Case already recorded. A repeated generation requires a new user decision.')
url = f'http://127.0.0.1:{args.port}'
for port in [args.port, 64270]:
    q = requests.get(f'http://127.0.0.1:{port}/queue', timeout=10).json()
    if q.get('queue_running') or q.get('queue_pending'):
        raise SystemExit(f'Backend {port} has tasks; no submission made.')
info = requests.get(url+'/object_info', timeout=30).json()
prompt = '''建议时长：约2秒
一、基础设定
横屏写实视频，夜晚的室内工作台，一只红色发条玩具机器人站在深色木桌上。
二、声音总则
无背景音乐、无对白、无旁白，室内环境安静。
三、氛围、画质与摄影风格
暖色台灯照明，金属和木材纹理清晰，自然电影质感。
四、画面内容与镜头执行
镜头基准：中景，平视，固定机位，焦点落在机器人上。
约0—0.4秒：机器人直立，双脚接触桌面，头部轻轻转向前方。
约0.4—1.8秒：机器人向前迈出两小步，双臂自然摆动，脚底落桌时发出轻微金属敲击声。
约1.8—2.3秒：机器人双脚站稳，手臂逐渐停止摆动。
五、负面词
肢体增生、主体变形、画面闪烁、镜头跳切、文字水印。'''
def n(kind, **inputs): return {'class_type':kind, 'inputs':inputs}
g = {
 '2':n('MiniMaxH3ImageToVideo',prompt=prompt,width=864,height=480,length=56,clip=['9',0],vae=['10',0]),
 '3':n('RandomNoise',noise_seed=2026091501),
 '4':n('BasicScheduler',scheduler='simple',steps=10,denoise=1,model=['6',0]),
 '5':n('UNETLoader',unet_name='minimax_h3_fl2va_pruned_int8_convrot.safetensors',weight_dtype='default'),
 '6':n('MiniMaxH3MemoryEfficientSageAttentionPatch',model=['5',0]),
 '9':n('CLIPLoader',clip_name='qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors',type='minimax',device='default'),
 '10':n('VAELoader',vae_name='minimax_h3_video_vae_fp16.safetensors'),
 '11':n('VAELoader',vae_name='minimax_h3_audio_vae_fp32.safetensors'),
 '12':n('BasicGuider',model=['6',0],conditioning=['2',0]),
 '13':n('KSamplerSelect',sampler_name='res_multistep'),
 '14':n('SamplerCustomAdvanced',noise=['3',0],guider=['12',0],sampler=['13',0],sigmas=['4',0],latent_image=['2',1]),
 '15':n('VAEDecode',samples=['14',0],vae=['10',0]),
 '16':n('VAEDecodeAudio',samples=['14',0],vae=['11',0]),
 '18':n('CreateVideo',fps=24,bit_depth=8,images=['15',0],audio=['16',0]),
 '19':n('SaveVideo',filename_prefix=f'upgrade035/{args.case}',format='auto',codec='auto',video=['18',0]),
}
if args.acceleration == 'spectrum':
    g['7']=n('SpectrumApplyMiniMaxH3',model=['6',0],enabled=True,blend_weight=0.5,degree=4,ridge_lambda=0.1,window_size=2,flex_window=0.75,warmup_steps=5,tail_actual_steps=1,max_history=8,debug=False,history_storage='system_ram')
    g['4']['inputs']['model']=['7',0]
    g['12']['inputs']['model']=['7',0]
elif args.acceleration == 'turbo':
    names=info['MiniMaxH3TurboLoRA']['input']['required']['lora_name'][0]
    selected=[x for x in names if 'step600' in x.lower() and 'ema' in x.lower()]
    if len(selected)!=1: raise SystemExit(f'Turbo LoRA selection is ambiguous: {selected}')
    g['7']=n('MiniMaxH3TurboLoRA',model=['5',0],lora_name=selected[0],strength=1,low_vram=False)
    g['6']['inputs']['model']=['7',0]
    g['13']=n('MiniMaxH3TurboSampler')
    g['4']['inputs']['steps']=6
missing = [x['class_type'] for x in g.values() if x['class_type'] not in info]
if missing: raise SystemExit(f'Missing nodes: {missing}')
result = {'case':args.case,'port':args.port,'mode':'T2VA','width':864,'height':480,'frames':56,'steps':g['4']['inputs']['steps'],'seed':2026091501,'sage':True,'spectrum':args.acceleration=='spectrum','turbo':args.acceleration=='turbo','workflow':g,'state':'submitting','started':time.time()}
def save(): record.write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8')
save()
try:
    response = requests.post(url+'/prompt',json={'prompt':g,'client_id':'prism-upgrade035-test'},timeout=30)
    result['submission'] = response.json()
    response.raise_for_status()
    pid = result['submission']['prompt_id']
    result['state']='running';save()
    print(f'{args.case}: submitted {pid}',flush=True)
    peak=0; last=0
    while time.time()-result['started'] < 1200:
        hist=requests.get(url+'/history/'+pid,timeout=20).json().get(pid)
        gpu=subprocess.run(['nvidia-smi','--query-gpu=memory.used','--format=csv,noheader,nounits'],capture_output=True,text=True)
        if gpu.returncode==0: peak=max(peak,int(gpu.stdout.splitlines()[0]))
        if hist:
            result.update(history=hist,state=hist.get('status',{}).get('status_str','unknown'),elapsed_seconds=time.time()-result['started'],peak_device_vram_mib=peak)
            save();print(json.dumps({k:v for k,v in result.items() if k not in ['workflow','history']},ensure_ascii=False),flush=True)
            if result['state']!='success': raise SystemExit('Generation failed; no retry performed.')
            break
        if time.time()-last>25:
            print(f'{args.case}: running {time.time()-result["started"]:.0f}s, peak device VRAM {peak} MiB',flush=True);last=time.time()
        time.sleep(5)
    else:
        result['state']='monitor_timeout';save();raise SystemExit('Monitoring timed out; inspect queue, do not resubmit.')
except Exception as exc:
    result.update(state='error',error=str(exc),elapsed_seconds=time.time()-result['started']);save();raise
