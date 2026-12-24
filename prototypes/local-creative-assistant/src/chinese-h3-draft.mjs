const MODE_NAMES = {
  T2VA: "文生视频",
  I2VA: "首帧生视频",
  FL2VA: "首尾帧生视频",
  L2VA: "尾帧生视频",
  Ref2VA: "全能参考",
};

const DRAFT_FIELDS = [
  ["basic_setting", "1. 基础设定"],
  ["sound_policy", "2. 声音总则"],
  ["visual_style", "3. 氛围、画质与摄影风格"],
  ["execution", "4. 画面内容与镜头执行"],
  ["negative_terms", "5. 负面词"],
];

function requireChineseText(value, field) {
  if (typeof value !== "string" || value.trim() === "") throw new Error(`${field}不能为空`);
  if (!/[\u3400-\u9fff]/.test(value)) throw new Error(`${field}必须使用中文`);
  return value.trim();
}

export function validateChineseH3Draft(value, expectedMode) {
  if (!MODE_NAMES[expectedMode]) throw new Error(`不支持的生成方式：${expectedMode}`);
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("中文提示词草稿必须是结构化对象");
  if (value.mode !== expectedMode) throw new Error("模型返回的生成方式与用户选择不一致");
  for (const [field] of DRAFT_FIELDS) requireChineseText(value[field], field);
  const combined = DRAFT_FIELDS.map(([field]) => value[field]).join("\n");
  if (/(?:integrated_multimodal_description|overall_soundscape|non_diegetic_music|subject_definitions|retention_analysis|detailed_description)\s*:/i.test(combined)) {
    throw new Error("中文草稿阶段不得提前输出英文H3字段");
  }
  return true;
}

export function formatChineseH3Draft(value, { mode, durationSeconds, referenceNotes = "" }) {
  validateChineseH3Draft(value, mode);
  const header = [
    `建议时长：${Number(durationSeconds)}秒`,
    `生成方式：${MODE_NAMES[mode]}`,
  ];
  if (referenceNotes.trim()) header.push(`参考素材：${referenceNotes.trim()}`);
  const sections = DRAFT_FIELDS.map(([field, heading]) => `${heading}\n${value[field].trim()}`);
  return `${header.join("\n")}\n\n${sections.join("\n\n")}`;
}

export function modeName(mode) {
  return MODE_NAMES[mode] || mode;
}
