"""Read-only dependency preflight for Studio's FaceRefine adapter."""
import importlib
from pathlib import Path
from aiohttp import web
import folder_paths
from server import PromptServer
class PRISMFaceAudio:
    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {"images": ("IMAGE",), "fps": ("FLOAT", {"default": 24.0})}, "optional": {"audio": ("AUDIO",)}}
    RETURN_TYPES = ("AUDIO",)
    FUNCTION = "prepare"
    CATEGORY = "PRISM/Face Refine"
    def prepare(self, images, fps, audio=None):
        if audio is not None:
            return (audio,)
        import torch
        samples = max(32000, round(len(images) / max(float(fps), 1.0) * 32000))
        return ({"waveform": torch.zeros((1, 2, samples)), "sample_rate": 32000},)

from .shared_detection import PRISMFaceDetect
NODE_CLASS_MAPPINGS = {"PRISMFaceAudio": PRISMFaceAudio, "PRISMFaceDetect": PRISMFaceDetect}

def capabilities():
    missing = []
    for name, label in [('ultralytics', '人脸检测依赖'), ('scipy', '裁切平滑依赖'), ('insightface', 'InsightFace 身份识别'), ('onnxruntime', 'ONNX Runtime'), ('scenedetect', '镜头切换检测')]:
        try:
            importlib.import_module(name)
        except Exception as error:
            missing.append(label + ': ' + str(error))
    root = Path(folder_paths.models_dir) / 'insightface' / 'models' / 'buffalo_l'
    for name in ['det_10g.onnx', 'w600k_r50.onnx']:
        if not (root / name).is_file():
            missing.append('身份模型 ' + name)
    return {'ok': True, 'available': not missing, 'missing': missing}

@PromptServer.instance.routes.get('/prism_face_refine/capabilities')
async def get_capabilities(request):
    import asyncio
    return web.json_response(await asyncio.get_event_loop().run_in_executor(None, capabilities))
