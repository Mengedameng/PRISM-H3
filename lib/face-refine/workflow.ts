import template from "./template.json";

type Graph = Record<string, { class_type: string; inputs: Record<string, unknown>; _meta?: { title: string } }>;
type Info = Record<string, { output?: string[]; input?: { required?: Record<string, unknown>; optional?: Record<string, unknown> } }>;
export type FaceModels = { referenceModel: string; textEncoder: string; videoVae: string; audioVae: string; lora: string; detector: string; sageAttention?: boolean; sharedDetection?: boolean };

export const DEFAULT_FACE_PROMPT = `角色资产参考：当前人物的人脸参考图。
动作参考：当前原片的人脸裁切视频。
建议时长：跟随原片。

基础设定
沿用原片中的人物身份、服装和场景。

声音总则
保留原片音轨，无新增背景音乐、对白或旁白。

氛围、画质与摄影风格
沿用原片光照与肤色，呈现自然皮肤质感和清晰五官。

画面内容与镜头执行
镜头基准：沿用原片人脸裁切视频的视角与运动。
全段：人物按原片时序保持头部朝向、眼神、表情与嘴部动作，完善五官细节，面部位置跟随原片。

负面词
身份漂移，五官变形，表情突变，口型错位，塑料皮肤，面部闪烁，边缘接缝。`;

function choices(info: Info, node: string, input: string): string[] {
  const field = info[node]?.input?.required?.[input] ?? info[node]?.input?.optional?.[input];
  if (!Array.isArray(field)) return [];
  const values = Array.isArray(field[0]) ? field[0] : field[1]?.options;
  return Array.isArray(values) ? values.filter((value): value is string => typeof value === "string") : [];
}

export function faceReadiness(info: Info, automatic = false) {
  const pick = (node: string, input: string, tested: string, tokens: string[]) => {
    const values = choices(info, node, input);
    return values.find(value => value === tested) || values.find(value => tokens.every(token => value.toLowerCase().includes(token))) || "";
  };
  const models: FaceModels = {
    referenceModel: pick("UNETLoader", "unet_name", String(template["5"].inputs.unet_name), ["minimax", "h3", "ref2va"]),
    textEncoder: pick("CLIPLoader", "clip_name", String(template["7"].inputs.clip_name), ["qwen3", "minimax"]),
    videoVae: pick("VAELoader", "vae_name", String(template["8"].inputs.vae_name), ["minimax", "video", "vae"]),
    audioVae: pick("VAELoader", "vae_name", String(template["9"].inputs.vae_name), ["minimax", "audio", "vae"]),
    lora: pick("LoraLoaderModelOnly", "lora_name", String(template["6"].inputs.lora_name), ["minimax", "turbo", "8step", "v1.0"]),
    detector: pick("H3FaceTrackCrop", "detector", "face_yolov8m.pt", ["face_yolov8m.pt"]),
    sageAttention: !!info.MiniMaxH3MemoryEfficientSageAttentionPatch,
    sharedDetection: !!info.PRISMFaceDetect && !!info.H3FaceSelect?.input?.optional?.shared_detection,
  };
  const missing = [...new Set(Object.values(template).map(node => node.class_type))].filter(node => !info[node]);
  if (automatic && !info.ImageFromBatch) missing.push("ImageFromBatch");
  const labels = { referenceModel: "Ref2VA 模型", textEncoder: "文本编码器", videoVae: "视频 VAE", audioVae: "音频 VAE", lora: "8 步 Turbo LoRA", detector: "人脸检测模型" };
  for (const key of Object.keys(labels) as Array<keyof typeof labels>) if (!models[key]) missing.push(labels[key]);
  return { available: missing.length === 0, missing, models };
}

// Append to one backend job so the second stage survives switching browser tabs.
// Node 16 is the completed source video, including optional crop/upscale/second pass.
export function appendAutomaticFaceRefine(workflow: Record<string, unknown>, models: FaceModels, seed: number) {
  const sourceVideo = workflow["16"] as Graph[string] | undefined;
  if (sourceVideo?.class_type !== "CreateVideo") throw new Error("自动人脸精修缺少原片输出节点");
  const graph = buildFaceWorkflow({ video: "", denoise: 0.4, seed }, models);
  delete graph["1"];
  graph["4"] = { class_type: "ImageFromBatch", inputs: { image: ["3", 0], batch_index: 0, length: 1 } };
  for (const [id, node] of Object.entries(graph)) {
    const inputs = Object.fromEntries(Object.entries(node.inputs).map(([key, value]) => [key,
      Array.isArray(value) && value.length === 2 && typeof value[0] === "string" && typeof value[1] === "number"
        ? [`face_${value[0]}`, value[1]] : value,
    ]));
    if (id === "2") inputs.video = ["16", 0];
    const key = `face_${id}`;
    if (workflow[key]) throw new Error("自动人脸精修节点编号冲突");
    workflow[key] = { ...node, inputs, _meta: { title: id === "22" ? "保存人脸精修版" : `自动人脸精修 · ${node.class_type}` } };
  }
}

export function validFaceInput(value: unknown, extensions: string[]) {
  return typeof value === "string" && value.length <= 300 && !/[\\:\x00-\x1f]/.test(value) && !value.startsWith("/") && !value.split("/").some(part => !part || part === "." || part === "..") && extensions.includes(value.split(".").pop()?.toLowerCase() || "");
}

export function buildFaceWorkflow(config: { video: string; image?: string; prompt?: string; referenceFrame?: number; denoise: number; seed: number }, models: FaceModels): Graph {
  const graph = structuredClone(template) as Graph;
  graph["1"].inputs.file = config.video;
  if (config.image) graph["4"].inputs.image = config.image;
  else graph["4"] = { class_type: 'ImageFromBatch', inputs: { image: ['3', 0], batch_index: config.referenceFrame ?? 0, length: 1 } };
  graph["5"].inputs.unet_name = models.referenceModel;
  graph["6"].inputs.lora_name = models.lora;
  graph["7"].inputs.clip_name = models.textEncoder;
  graph["8"].inputs.vae_name = models.videoVae;
  graph["9"].inputs.vae_name = models.audioVae;
  graph["3"].inputs.detector = models.detector;
  graph["10"].inputs.prompt = config.prompt?.trim() || DEFAULT_FACE_PROMPT;
  graph["15"].inputs.denoise = config.denoise;
  graph["17"].inputs.noise_seed = config.seed;
  graph["22"].inputs.filename_prefix = `PRISM_H3_FACE_REFINE_${crypto.randomUUID()}`;
  if (models.sageAttention) {
    graph['27'] = { class_type: 'MiniMaxH3MemoryEfficientSageAttentionPatch', inputs: { model: ['6', 0] } };
    graph['12'].inputs.model = ['27', 0];
  }
  return graph;
}

export type FaceSubject = { id: string; name: string; image?: string; image2?: string; prompt?: string; referenceFrame?: number; denoise: number; seed: number; selection: 'identity' | 'manual' | 'largest_face'; picks?: number[]; identityTrack: boolean };
export type FaceBatch = { video: string; subjects: FaceSubject[]; cutDetection: boolean; scanToken?: string };

export function advancedFaceReadiness(info: Info) {
  const base = faceReadiness(info);
  const fields = { ...info.H3FaceTrackCrop?.input?.required, ...info.H3FaceTrackCrop?.input?.optional };
  const selection = { ...info.H3FaceSelect?.input?.required, ...info.H3FaceSelect?.input?.optional };
  const missing = [...base.missing];
  if (!info.ImageFromBatch) missing.push('ImageFromBatch');
  if (!info.PRISMFaceAudio) missing.push("PRISM 人脸精修音轨适配组件");
  if (info.SaveVideo?.output?.[0] !== 'VIDEO') missing.push('支持视频输出的 SaveVideo 节点');
  for (const name of ['face_pick', 'identity_track', 'identity_reference']) if (!fields[name]) missing.push(`人脸追踪接口 ${name}`);
  for (const name of ['confirmed_pick', 'identity_reference', 'cut_detection']) if (!selection[name]) missing.push(`人脸选择接口 ${name}`);
  if (!choices(info, 'H3FaceSelect', 'select').includes('identity_reference')) missing.push('按参考图选脸');
  return { ...base, advancedAvailable: missing.length === 0, advancedMissing: missing };
}

export function validateFaceBatch(body: FaceBatch) {
  if (!validFaceInput(body.video, ['mp4', 'mov', 'webm', 'mkv'])) throw new Error('请上传原视频。');
  if (!Array.isArray(body.subjects) || !body.subjects.length || body.subjects.length > 8) throw new Error('请设置 1～8 位精修人物。');
  if (typeof body.cutDetection !== 'boolean') throw new Error('请选择镜头切换检测设置。');
  const ids = new Set();
  for (const s of body.subjects) {
    if (!s || typeof s.id !== 'string' || !s.id || s.id.length > 100 || ids.has(s.id)) throw new Error('人物编号无效或重复。');
    ids.add(s.id);
    if (typeof s.name !== 'string' || !s.name.trim() || s.name.length > 80) throw new Error('请填写人物名称。');
    if (s.image !== undefined && s.image !== '' && !validFaceInput(s.image, ['png','jpg','jpeg','webp']) || s.image2 !== undefined && s.image2 !== '' && !validFaceInput(s.image2, ['png','jpg','jpeg','webp'])) throw new Error(`${s.name}：参考图路径无效。`);
    if (s.prompt !== undefined && (typeof s.prompt !== 'string' || s.prompt.length > 12000) || !Number.isFinite(s.denoise) || s.denoise < .1 || s.denoise > .6 || !Number.isSafeInteger(s.seed) || s.seed < 0) throw new Error(`${s.name}：提示词、强度或种子无效。`);
    if (s.referenceFrame !== undefined && (!Number.isSafeInteger(s.referenceFrame) || s.referenceFrame < 0)) throw new Error('参考帧无效。');
    if (!['identity','manual','largest_face'].includes(s.selection) || typeof s.identityTrack !== 'boolean') throw new Error('选脸设置无效。');
    if (body.subjects.length > 1 && s.selection === 'largest_face') throw new Error('多人精修请逐人指定参考身份或手动选脸。');
    if (s.selection === 'identity' && !s.image) throw new Error('按参考图识别需要上传角色参考图。');
    if (s.selection === 'identity' && !s.identityTrack) throw new Error('按参考图识别需要开启身份追踪。');
    if (s.selection === 'manual' && (!Array.isArray(s.picks) || !s.picks.length || s.picks.length > 500 || !s.picks.every(n => Number.isInteger(n) && n >= -1 && n <= 63) || s.picks.every(n => n === -1))) throw new Error(`${s.name}：请逐镜头选脸，至少选择一个镜头。`);
  }
}

// Detect and select against the unchanged source; accumulate composites in list order.
// Saving each stage makes a later failure recoverable without discarding completed people.
export function buildFaceBatchWorkflow(config: FaceBatch, models: FaceModels): { workflow: Graph; stages: Array<{ id: string; name: string; saveNode: string }> } {
  validateFaceBatch(config);
  const workflow: Graph = {}, stages: Array<{ id: string; name: string; saveNode: string }> = [];
  const runId = crypto.randomUUID();
  config.subjects.forEach((s, index) => {
    const prefix = `person_${index}_`;
    const graph = buildFaceWorkflow({ ...s, video: config.video }, models);
    graph['26'] = { class_type: 'PRISMFaceAudio', inputs: { images: ['2', 0], fps: ['2', 2], audio: ['2', 1] } };
    graph['12'].inputs.audio = ['26', 0];
    graph['3'].inputs.identity_track = s.identityTrack;
    graph['3'].inputs.identity_model = 'insightface';
    graph['3'].inputs.identity_threshold = 0;
    graph['3'].inputs.cut_detection = config.cutDetection ? 'auto (pyscenedetect)' : 'none';
    if (s.selection === 'identity' || s.selection === 'manual') {
      graph['23'] = { class_type: 'H3FaceSelect', inputs: {
        video: config.video, detector: models.detector, confidence: .35,
        select: s.selection === 'identity' ? 'identity_reference' : 'manual', select_index: 0,
        confirmed_pick: s.selection === 'manual' ? s.picks!.join(',') : '',
        cut_detection: config.cutDetection ? 'auto (pyscenedetect)' : 'none', cut_threshold: 3,
        identity_model: 'insightface', identity_threshold: 0,
        ...(s.selection === 'identity' ? { identity_reference: ['4', 0] } : {}),
      } };
      graph['3'].inputs.face_pick = ['23', 2];
      graph['3'].inputs.images = ['23', 0];
      if (models.sharedDetection) graph['23'].inputs.shared_detection = ['shared_detection', 0];
    }
    if (s.selection === 'identity') graph['3'].inputs.identity_reference = ['4', 0];
    if (s.image2) {
      graph['24'] = { class_type: 'LoadImage', inputs: { image: s.image2 } };
      graph['10'].inputs['ref_images.ref_image_2'] = ['24', 0];
    }
    graph['22'].inputs.filename_prefix = `PRISM_H3_FACE_REFINE_${runId}/person_${index + 1}`;
    for (const [id, node] of Object.entries(graph)) {
      if (index && ['1','2'].includes(id)) continue;
      const inputs = Object.fromEntries(Object.entries(node.inputs).map(([key, value]) => [key,
        Array.isArray(value) && value.length === 2 && typeof value[0] === 'string' && typeof value[1] === 'number'
          ? [value[0] === 'shared_detection' ? value[0] : `${['1','2'].includes(value[0]) ? 'person_0_' : prefix}${value[0]}`, value[1]] : value,
      ]));
      if (id === '3' && index) inputs.images = [`person_${index - 1}_25`, 0];
      if (id === '20' && index) inputs.base_images = [`person_${index - 1}_25`, 0];
      workflow[prefix + id] = { ...node, inputs, _meta: { title: `${s.name} · ${id === '22' ? '保存精修结果' : node.class_type}` } };
    }
    // SaveVideo passes the video through only after it has written the stage output.
    workflow[prefix + '25'] = { class_type: 'GetVideoComponents', inputs: { video: [prefix + '22', 0] } };
    stages.push({ id: s.id, name: s.name, saveNode: prefix + '22' });
  });
  if (models.sharedDetection && config.subjects.some(s => s.selection !== 'largest_face')) {
    workflow.shared_detection = { class_type: 'PRISMFaceDetect', inputs: {
      video: config.video, images: ['person_0_2', 0], audio: ['person_0_2', 1], fps: ['person_0_2', 2],
      detector: models.detector, confidence: .35, cut_detection: config.cutDetection ? 'auto (pyscenedetect)' : 'none', cut_threshold: 3,
    } };
  }
  return { workflow, stages };
}
