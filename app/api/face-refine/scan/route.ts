import { faceRuntimeReadiness } from '@/lib/face-refine/runtime';
import { COMFY_URL, comfyFetch, jsonError } from '@/lib/comfy';
import { validFaceInput } from '@/lib/face-refine/workflow';
import { issueFaceScan } from '@/lib/face-refine/selection';
export async function POST(request: Request) {
  try {
    const body = await request.json();
    if (!validFaceInput(body.video, ['mp4','mov','webm','mkv']) || typeof body.cutDetection !== 'boolean') return jsonError(new Error('请先上传视频并设置镜头检测。'), 400);
    const ready = await faceRuntimeReadiness(await (await comfyFetch('/object_info')).json());
    if (!ready.advancedAvailable) return jsonError(new Error(`选脸组件尚未就绪：${ready.advancedMissing.join('、')}`), 409);
    const queue = await (await comfyFetch('/queue')).json();
    if (queue.queue_running?.length || queue.queue_pending?.length) return jsonError(new Error('请等待生成队列空闲后扫描人脸。'), 409);
    const response = await comfyFetch('/h3_facerefine/scan', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ video: body.video, detector: ready.models.detector, confidence: .35, select: 'manual', cut_detection: body.cutDetection ? 'auto (pyscenedetect)' : 'none', cut_threshold: 3, skip_first_frames: 0, frame_load_cap: 0, select_every_nth: 1 }) });
    const data = await response.json();
    if (data.error || !Array.isArray(data.shots) || !data.shots.length) return jsonError(new Error(data.error || '没有找到可供选脸的镜头。'), 422);
    return Response.json({ ok: true, shots: data.shots, frames: data.frames, fps: data.fps, scanToken: issueFaceScan(body.video, COMFY_URL, ready.models.detector, body.cutDetection, data.shots.map((s: { faces: number }) => s.faces), data.shots.map((s: { frame: number }) => s.frame)) });
  } catch (error) { return jsonError(error); }
}
