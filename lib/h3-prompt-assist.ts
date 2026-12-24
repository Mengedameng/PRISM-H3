import type { GenerationMode } from "@/lib/h3-workflow";

export type PromptAssistMode = GenerationMode;

export type PromptAssistRequest = {
  mode: PromptAssistMode;
  brief: string;
  seconds: number;
  referenceImages: number;
  referenceVideos: number;
  referenceAudios: number;
};

const baseSections = ["integrated_multimodal_description:", "overall_soundscape:", "non_diegetic_music:"] as const;
const referenceSections = ["subject_definitions:", "summary:", "retention_analysis:", "detailed_description:", "overall_soundscape:", "non_diegetic_music:"] as const;

function orderedSections(prompt: string, sections: readonly string[]) {
  let cursor = -1;
  for (const section of sections) {
    const next = prompt.indexOf(section);
    if (next < 0 || next <= cursor) return false;
    cursor = next;
  }
  return true;
}

export function validatePromptAssistOutput(mode: PromptAssistMode, value: unknown, referenceCounts?: Pick<PromptAssistRequest, "referenceImages" | "referenceVideos" | "referenceAudios">) {
  if (typeof value !== "string") return "提示词服务没有返回文本";
  const prompt = value.trim();
  if (prompt.length < 80) return "生成结果过短，未形成可用的 H3 提示词";
  if (prompt.length > 24_000) return "生成结果过长，请缩短创作意图后重试";
  const sections = mode === "reference" ? referenceSections : baseSections;
  if (!orderedSections(prompt, sections)) return mode === "reference" ? "生成结果缺少或乱序包含 Ref2VA 的六个固定段落" : "生成结果缺少或乱序包含 H3 的三个固定段落";
  if (mode === "first" && !/^For the target video, at 0\.00 seconds into the target video, <Picture 1> \(from \[Shot 1\]\) is fully referenced\./.test(prompt)) return "首帧模式必须以 Picture 1 的 0.00 秒对齐指令开头";
  if (mode === "first-last" && !/^How the reference pictures align with the target video — Picture 1 \(from Shot 1\) aligns with the 0\.00-second mark of the target video; Picture 2 \(from \[Shot \d+\]\) aligns with the \d+\.\d{2}-second mark of the target video\./.test(prompt)) return "首尾帧模式必须以 Picture 1 与 Picture 2 的对齐指令开头";
  if (mode === "last" && !/^How the reference pictures align with the target video — <Picture 1> \(from \[Shot \d+\]\) aligns with the \d+\.\d{2}-second mark of the target video\./.test(prompt)) return "尾帧模式必须以 Picture 1 的末尾对齐指令开头";
  if (mode === "reference") {
    const counts = referenceCounts || { referenceImages: 0, referenceVideos: 0, referenceAudios: 0 };
    const tags = [...prompt.matchAll(/<(Picture|Video|Audio)\s+(\d+)>/g)];
    if (!tags.length) return "全能参考提示词必须使用至少一个参考标签";
    for (const [, type, indexText] of tags) {
      const max = type === "Picture" ? counts.referenceImages : type === "Video" ? counts.referenceVideos : counts.referenceAudios;
      const index = Number(indexText);
      if (index < 1 || index > max) return `生成结果引用了不存在的 <${type} ${index}>`;
    }
  }
  return "";
}

export function promptAssistInputSummary(request: PromptAssistRequest) {
  const duration = `${request.seconds.toFixed(2)} seconds`;
  if (request.mode === "text") return `T2VA, no reference assets, target duration ${duration}.`;
  if (request.mode === "first") return `I2VA, Picture 1 is the supplied first frame, target duration ${duration}.`;
  if (request.mode === "first-last") return `FL2VA, Picture 1 is the supplied first frame and Picture 2 is the supplied last frame, target duration ${duration}.`;
  return `Ref2VA, ${request.referenceImages} images, ${request.referenceVideos} videos, and ${request.referenceAudios} audio tracks are available in that order, target duration ${duration}.`;
}
