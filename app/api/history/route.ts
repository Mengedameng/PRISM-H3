import { comfyFetch, jsonError } from "@/lib/comfy";
import type { GenerationMode } from "@/lib/h3-workflow";
import fs from "node:fs";
import path from "node:path";

const HISTORY_BACKEND_SCAN_LIMIT = 200;

type PromptNode = {
  class_type?: string;
  inputs?: Record<string, unknown>;
  _meta?: { title?: string };
};

type StatusMessage = [
  string,
  { timestamp?: number; exception_message?: string }?,
];

type HistoryValue = {
  prompt?: [
    unknown,
    unknown,
    Record<string, PromptNode>,
    { h3_local_console?: Record<string, unknown> }?,
  ];
  outputs?: Record<
    string,
    { images?: Array<{ filename?: string; subfolder?: string; type?: string }> }
  >;
  status?: {
    messages?: StatusMessage[];
    status_str?: string;
    completed?: boolean;
  };
};

type ParsedItem = {
  promptId: string;
  startedAt: number;
  mode: GenerationMode;
  [key: string]: unknown;
};

type OutputVariant = {
  role: "first-pass" | "second-pass" | "final";
  label: string;
  filename: string;
  subfolder: string;
  type: string;
};

type MediaReference = {
  filename: string;
  subfolder: string;
  type: "input";
  label: string;
  kind: "image" | "video" | "audio";
};

function findNode(graph: Record<string, PromptNode>, className: string) {
  return Object.entries(graph).find(([, node]) => node.class_type === className);
}

function findFirstNode(graph: Record<string, PromptNode>, classNames: string[]) {
  for (const className of classNames) {
    const found = findNode(graph, className);
    if (found) return found;
  }
  return undefined;
}

function herrgottsReferences(graph: Record<string, PromptNode>) {
  return Object.entries(graph)
    .filter(([, node]) => node.class_type === "LoadImage" && typeof node.inputs?.image === "string")
    .map(([nodeId, node]) => {
      const title = String(node._meta?.title || "");
      const picture = title.match(/@图片\s*(\d+)/);
      const label = picture
        ? `参考图 ${picture[1]}`
        : title.includes("尾帧")
          ? "尾帧"
          : title.includes("首帧")
            ? "首帧"
            : "";
      return label ? inputImage(graph, [nodeId, 0], label) : null;
    })
    .filter((item): item is MediaReference => Boolean(item));
}

function findUserLoras(graph: Record<string, PromptNode>) {
  return Object.entries(graph).filter(([, node]) =>
    node.class_type === "LoraLoaderModelOnly" &&
    (String(node._meta?.title || "").startsWith("PRISM 用户 LoRA") ||
      String(node.inputs?.lora_name || "").replaceAll("\\", "/").toLowerCase().startsWith("prism_user/")),
  );
}

function activeOutputDirectory() {
  try {
    const settingsPath = process.env.PRISM_H3_SETTINGS_PATH || "";
    const settings = JSON.parse(fs.readFileSync(settingsPath, "utf8"));
    if (typeof settings.outputDirectory === "string" && settings.outputDirectory) return path.resolve(settings.outputDirectory);
    const profiles = Array.isArray(settings.backendProfiles) ? settings.backendProfiles : [];
    const profile = profiles.find((item: { id?: string }) => item?.id === settings.selectedBackendId) || profiles[0];
    if (typeof profile?.launcher === "string" && profile.launcher) {
      return path.join(path.dirname(path.resolve(profile.launcher)), "ComfyUI", "output");
    }
  } catch {
    // The ComfyUI relative media route remains available when desktop settings cannot be read.
  }
  return "";
}

function inputImage(
  graph: Record<string, PromptNode>,
  value: unknown,
  label: string,
): MediaReference | null {
  const visited = new Set<string>();
  let current: unknown = value;
  while (current) {
    if (typeof current === "string") {
      const stored = current.replaceAll("\\", "/").replace(/^\/+|\/+$/g, "");
      if (!stored || stored.includes("..")) return null;
      const separator = stored.lastIndexOf("/");
      return {
        filename: separator >= 0 ? stored.slice(separator + 1) : stored,
        subfolder: separator >= 0 ? stored.slice(0, separator) : "",
        type: "input",
        label,
        kind: "image",
      };
    }
    if (!Array.isArray(current)) return null;
    const nodeId = String(current[0]);
    if (visited.has(nodeId)) return null;
    visited.add(nodeId);
    const node = graph[nodeId];
    if (!node) return null;
    if (typeof node.inputs?.image === "string") current = node.inputs.image;
    else current = node.inputs?.image;
  }
  return null;
}

function aspectRatioKey(width: number, height: number) {
  const ratio = height > 0 ? width / height : 16 / 9;
  const options = [
    { key: "16:9", value: 16 / 9 },
    { key: "9:16", value: 9 / 16 },
    { key: "1:1", value: 1 },
    { key: "4:3", value: 4 / 3 },
    { key: "3:4", value: 3 / 4 },
  ];
  return options.sort((left, right) => Math.abs(left.value - ratio) - Math.abs(right.value - ratio))[0].key;
}

function linkedStoredMedia(
  graph: Record<string, PromptNode>,
  value: unknown,
  kind: "video" | "audio",
  label: string,
): MediaReference | null {
  const visited = new Set<string>();
  let current = Array.isArray(value) ? String(value[0]) : "";
  while (current && !visited.has(current)) {
    visited.add(current);
    const node = graph[current];
    if (!node) return null;
    const raw = kind === "video" && node.class_type === "LoadVideo"
      ? node.inputs?.file
      : kind === "audio" && node.class_type === "LoadAudio"
        ? node.inputs?.audio
        : undefined;
    if (typeof raw === "string") {
      const stored = raw.replaceAll("\\", "/").replace(/^\/+|\/+$/g, "");
      if (!stored || stored.includes("..")) return null;
      const separator = stored.lastIndexOf("/");
      return {
        filename: separator >= 0 ? stored.slice(separator + 1) : stored,
        subfolder: separator >= 0 ? stored.slice(0, separator) : "",
        type: "input",
        label,
        kind,
      };
    }
    const next = Object.values(node.inputs || {}).find((input) => Array.isArray(input) && graph[String(input[0])]);
    current = Array.isArray(next) ? String(next[0]) : "";
  }
  return null;
}

function eventTimestamp(status?: HistoryValue["status"]) {
  const messages = status?.messages || [];
  const start = messages.find((entry) => entry?.[0] === "execution_start");
  const success = messages.find((entry) => entry?.[0] === "execution_success");
  const error = messages.find((entry) => entry?.[0] === "execution_error");
  return {
    startedAt: start?.[1]?.timestamp || 0,
    completedAt: success?.[1]?.timestamp || error?.[1]?.timestamp || 0,
    error: error?.[1]?.exception_message || "",
  };
}

export async function GET() {
  try {
    const response = await comfyFetch("/history?max_items=80");
    const raw = (await response.json()) as Record<string, HistoryValue>;
    const items = Object.entries(raw)
      .map(([promptId, value]): ParsedItem | null => {
        const fullGraph = value.prompt?.[2] || {};
        const graph = Object.fromEntries(Object.entries(fullGraph).filter(([id]) => !id.startsWith("face_")));
        const consoleData = value.prompt?.[3]?.h3_local_console || {};
        const operation = String(consoleData.operation || "");
        if (operation === "face-refine" || findNode(graph, "H3FaceStitch")) return null;
        const imageNode = findNode(graph, "MiniMaxH3ImageToVideo");
        const referenceNode = findNode(graph, "MiniMaxH3ReferenceToVideo");
        const herrgottsNode = findFirstNode(graph, [
          "H3ContinuousStartV11",
          "H3ContinuousContinueV11",
          "H3ContinuousAudioStartV12",
          "H3ContinuousAudioStartI2VV13",
          "H3ContinuousAudioContinueV12",
        ]);
        const h3Node = imageNode || referenceNode || herrgottsNode;
        if (!h3Node) return null;

        const scheduler = findNode(graph, "BasicScheduler")?.[1];
        const noise = findNode(graph, "RandomNoise")?.[1];
        const sage = findNode(graph, "MiniMaxH3MemoryEfficientSageAttentionPatch")?.[1];
        const teSpeed = findNode(graph, "TESpeedMiniMaxH3")?.[1];
        const spectrum = findNode(graph, "SpectrumApplyMiniMaxH3")?.[1];
        const rtxUpscale = findNode(graph, "RTXVideoSuperResolution")?.[1];
        const motionContext = findNode(graph, "MiniMaxH3MotionContext")?.[1];
        const motionTrim = findNode(graph, "MiniMaxH3MotionContextTrim")?.[1];
        const motionSave = findNode(graph, "MiniMaxH3MotionContextSaveLatent")?.[1];
        const turbo = findNode(graph, "MiniMaxH3TurboLoRA")?.[1];
        const customLoras = findUserLoras(graph).map(([, node]) => node);
        const standardLora = Object.entries(graph).find(([, node]) =>
          node.class_type === "LoraLoaderModelOnly" && !customLoras.includes(node),
        )?.[1];
        const standardLoraName = String(standardLora?.inputs?.lora_name || "").toLowerCase();
        const accelerationModel = turbo
          ? "turbo4"
          : standardLoraName.includes("8step") && standardLoraName.includes("v1.0")
            ? "lightx2v-544p-v1"
            : standardLoraName.includes("4step") && standardLoraName.includes("768p") && standardLoraName.includes("v1.0")
              ? "lightx2v-768p-v1"
              : "none";
        const crop = findNode(graph, "ImageCrop")?.[1];
        const firstScale = findNode(graph, "ImageScale")?.[1];
        const save = value.outputs?.face_22?.images?.[0]?.filename ? ["face_22", fullGraph.face_22] as const : findNode(graph, "SaveVideo");
        const outputs = save ? value.outputs?.[save[0]] : null;
        const media = outputs?.images?.[0];
        const outputVariants: OutputVariant[] = Object.entries(fullGraph)
          .filter(([, node]) => node.class_type === "SaveVideo")
          .flatMap(([nodeId, node]) => {
            const title = String(node._meta?.title || "");
            const role: OutputVariant["role"] = title.includes("一采")
              ? "first-pass"
              : title.includes("二采")
                ? "second-pass"
                : "final";
            const label = nodeId === "face_22" ? "人脸精修版" : role === "first-pass" ? "一采原片" : role === "second-pass" ? "二采增强" : consoleData.auto_face_refine ? "精修前原片" : "最终视频";
            return (value.outputs?.[nodeId]?.images || [])
              .filter((item) => Boolean(item.filename))
              .map((item) => ({
                role,
                label,
                filename: String(item.filename || ""),
                subfolder: String(item.subfolder || ""),
                type: String(item.type || "output"),
              }));
          })
          .sort((left, right) => (left.role === "first-pass" ? -1 : right.role === "first-pass" ? 1 : 0));
        const inputs = h3Node[1].inputs || {};
        const rtxInputs = rtxUpscale?.inputs || {};
        const sourceWidth = Number(crop?.inputs?.width || inputs.width || 0);
        const sourceHeight = Number(crop?.inputs?.height || inputs.height || 0);
        const rtxScale = Number(rtxInputs["resize_type.scale"] || 1);
        const targetDimensions = rtxInputs.resize_type === "target dimensions";
        const outputWidth = rtxUpscale
          ? targetDimensions
            ? Number(rtxInputs["resize_type.width"] || sourceWidth)
            : Math.max(8, Math.round((sourceWidth * rtxScale) / 8) * 8)
          : sourceWidth;
        const outputHeight = rtxUpscale
          ? targetDimensions
            ? Number(rtxInputs["resize_type.height"] || sourceHeight)
            : Math.max(8, Math.round((sourceHeight * rtxScale) / 8) * 8)
          : sourceHeight;
        const timing = eventTimestamp(value.status);
        const hasFirst = Boolean(inputs.first_frame);
        const hasLast = Boolean(inputs.last_frame);
        const recordedMode = String(consoleData.mode || "");
        const mode: GenerationMode = ["text", "first", "first-last", "reference"].includes(recordedMode)
          ? recordedMode as GenerationMode
          : referenceNode
            ? "reference"
            : hasFirst && hasLast
              ? "first-last"
              : hasFirst
                ? "first"
                : "text";
        const references = herrgottsNode
          ? herrgottsReferences(graph)
          : referenceNode
          ? [
              ...Object.entries(inputs)
              .filter(([key]) => key.startsWith("ref_images.ref_image_"))
              .sort(([left], [right]) => Number(left.split("_").pop()) - Number(right.split("_").pop()))
              .map(([, value], index) => inputImage(graph, value, `参考图 ${index + 1}`)),
              ...Object.entries(inputs)
                .filter(([key]) => key.startsWith("ref_videos.ref_video_"))
                .sort(([left], [right]) => Number(left.split("_").pop()) - Number(right.split("_").pop()))
                .map(([, value], index) => linkedStoredMedia(graph, value, "video", `参考视频 ${index + 1}`)),
              ...Object.entries(inputs)
                .filter(([key]) => key.startsWith("ref_audios.ref_audio_"))
                .sort(([left], [right]) => Number(left.split("_").pop()) - Number(right.split("_").pop()))
                .map(([, value], index) => linkedStoredMedia(graph, value, "audio", `参考音频 ${index + 1}`)),
            ].filter((item): item is MediaReference => Boolean(item))
          : [
              inputImage(graph, inputs.first_frame, "首帧"),
              inputImage(graph, inputs.last_frame, "尾帧"),
            ].filter((item): item is MediaReference => Boolean(item));
        const generationWidth = Number(inputs.width || consoleData.source_width || 0);
        const generationHeight = Number(inputs.height || consoleData.source_height || 0);
        const dimensionKey = `${generationWidth}x${generationHeight}`;
        const presetDimensions: Record<"480p" | "720p" | "1080p", Set<string>> = {
          "480p": new Set(["864x480", "480x864", "640x640", "768x576", "576x768"]),
          "720p": new Set(["1280x736", "736x1280", "960x960", "1152x864", "864x1152"]),
          "1080p": new Set(["1920x1088", "1088x1920", "1440x1440", "1664x1248", "1248x1664"]),
        };
        const resolution = (Object.entries(presetDimensions).find(([, sizes]) => sizes.has(dimensionKey))?.[0] || "custom") as "480p" | "720p" | "1080p" | "custom";
        const aspectRatio = aspectRatioKey(generationWidth, generationHeight);
        const frameFit = firstScale?.inputs?.crop === "disabled" ? "stretch" : "cover";

        const recordedFrames = Number(consoleData.delivery_frames || consoleData.actual_frames || consoleData.sampled_frames || 0);
        const inputFrames = Number(inputs.length || 0);
        const durationFrames = Math.round(Number(inputs.duration || consoleData.target_seconds || 0) * 24);
        const totalFrames = Math.max(0, recordedFrames || inputFrames || durationFrames);

        return {
          promptId,
          status: value.status?.status_str || "unknown",
          completed: Boolean(value.status?.completed),
          startedAt: timing.startedAt,
          completedAt: timing.completedAt,
          error: timing.error,
          mode,
          autoFaceRefine: Boolean(consoleData.auto_face_refine),
          prompt: String(inputs.prompt || ""),
          references,
          resolution,
          customWidth: resolution === "custom" ? generationWidth : undefined,
          customHeight: resolution === "custom" ? generationHeight : undefined,
          aspectRatio,
          frameFit,
          steps: Number(scheduler?.inputs?.steps || 0),
          seed: Number(noise?.inputs?.noise_seed || 0),
          sage: Boolean(sage),
          teSpeed: Boolean(teSpeed),
          spectrum: Boolean(spectrum?.inputs?.enabled),
          turbo: accelerationModel !== "none",
          accelerationModel,
          customLoras: customLoras.map((customLora) => ({
            loraName: String(customLora.inputs?.lora_name || ""),
            displayName: String(customLora._meta?.title || "").replace(/^PRISM 用户 LoRA ·\s*/, "") || "自定义 LoRA",
            strength: Number(customLora.inputs?.strength_model || 1),
          })),
          turboLowVram: Boolean(turbo?.inputs?.low_vram),
          cropDelivery: Boolean(crop),
          rtxUpscale: Boolean(rtxUpscale),
          rtxUpscaleScale: rtxScale,
          rtxUpscaleQuality: String(rtxInputs.quality || ""),
          width: outputWidth,
          height: outputHeight,
          frames: herrgottsNode
            ? totalFrames
            : Math.max(0, inputFrames - Number(Array.isArray(motionTrim?.inputs?.trim_frames) ? motionContext?.inputs?.context_length || 0 : motionTrim?.inputs?.trim_frames || 0)),
          seconds: herrgottsNode
            ? totalFrames / 24
            : Math.max(0, inputFrames - Number(Array.isArray(motionTrim?.inputs?.trim_frames) ? motionContext?.inputs?.context_length || 0 : motionTrim?.inputs?.trim_frames || 0)) / 24,
          motionContext: Boolean(motionSave || operation.startsWith("herrgotts")),
          chainId: String(consoleData.chain_id || "") || String(motionSave?.inputs?.filename_prefix || "").split("/").slice(-2, -1)[0] || "",
          segmentIndex: Number(consoleData.segment_index || motionSave?.inputs?.clip_index || 0),
          segmentCount: Number(consoleData.segment_count || 0),
          contextFrames: Number(consoleData.context_frames || motionContext?.inputs?.context_length || 0),
          prefix: String(save?.[1]?.inputs?.filename_prefix || ""),
          outputVariants,
          filename: media?.filename || "",
          subfolder: media?.subfolder || "",
          type: media?.type || "output",
          outputDirectory: activeOutputDirectory(),
        };
      })
      .filter((item): item is ParsedItem => item !== null)
      .sort((a, b) => b.startedAt - a.startedAt)
      .slice(0, HISTORY_BACKEND_SCAN_LIMIT);

    return Response.json({ ok: true, items });
  } catch (error) {
    return jsonError(error);
  }
}
