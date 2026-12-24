import { comfyFetch } from '@/lib/comfy';
import { advancedFaceReadiness } from './workflow';
export async function faceRuntimeReadiness(info: Parameters<typeof advancedFaceReadiness>[0]) {
  const ready = advancedFaceReadiness(info);
  if (!ready.advancedAvailable) return ready;
  try {
    const runtime = await (await comfyFetch('/prism_face_refine/capabilities', { signal: AbortSignal.timeout(15000) })).json();
    if (runtime.ok !== true || runtime.available !== true) {
      ready.advancedMissing.push(...(Array.isArray(runtime.missing) && runtime.missing.length ? runtime.missing : ['人脸精修运行依赖尚未就绪']));
      ready.advancedAvailable = false;
    }
  } catch { ready.advancedMissing.push('PRISM 人脸精修运行检查组件'); ready.advancedAvailable = false; }
  return ready;
}
