const BASE_MODES = new Set(["T2VA", "I2VA", "FL2VA", "L2VA"]);
const REF_TASK_TYPES = new Set([
  "keyframe completion",
  "reference generation",
  "video editing",
  "video continuation",
  "audio reuse",
  "audio reference",
]);
const VISUAL_RETENTION_MARKERS = "fully_preserved|partially_preserved|attribute_transfer|weak_reference";
const AUDIO_RETENTION_MARKERS = "fully_copy|partially_copy|reference|weak_reference";

function requireText(value, field) {
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error(`${field} must be a non-empty string`);
  }
  return value.trim();
}

function requireDuration(value) {
  const duration = Number(value);
  if (!Number.isFinite(duration) || duration <= 0 || duration > 60) {
    throw new Error("durationSeconds must be between 0 and 60");
  }
  return duration;
}

function seconds(value) {
  return requireDuration(value).toFixed(2);
}

function requiresNoMusic(input = "") {
  return /无(?:背景音乐|配乐)|no (?:background|non-diegetic) music/i.test(input);
}

function quotedDialogue(input = "") {
  if (!/(?:说|对白|台词|旁白|says?|dialogue|voiceover)/i.test(input)) return [];
  return [...input.matchAll(/[“\"]([^”\"]+)[”\"]/g)].map((match) => match[1].trim()).filter(Boolean);
}

function requireDialogueBlocks(description, input) {
  for (const line of quotedDialogue(input)) {
    const language = /[\u3400-\u9fff]/.test(line) ? "Chinese" : "English";
    if (!description.includes(`<d>[${language}] ${line}</d>`)) {
      throw new Error(`Dialogue must be preserved verbatim as <d>[${language}] ${line}</d>`);
    }
  }
}

function canonicalReferenceLabels(text = "") {
  const labels = [];
  const seen = new Set();
  for (const match of text.matchAll(/<?(Picture|Video|Audio)\s*(\d+)>?/gi)) {
    const type = match[1][0].toUpperCase() + match[1].slice(1).toLowerCase();
    const label = `<${type} ${Number(match[2])}>`;
    if (!seen.has(label)) {
      seen.add(label);
      labels.push(label);
    }
  }
  return labels;
}

function subjectLabels(text = "") {
  return [...new Set([...text.matchAll(/<Subject\s+(\d+)>/gi)].map((match) => `<Subject ${Number(match[1])}>`))];
}

function requireLabels(text, labels, field) {
  for (const label of labels) {
    if (!text.includes(label)) throw new Error(`${field} must include ${label}`);
  }
}

function escapeRegex(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function inferredRefTaskTypes(referenceNotes = "") {
  const notes = referenceNotes.toLowerCase();
  const types = [];
  const add = (type) => { if (!types.includes(type)) types.push(type); };
  const pictureNotes = notes.replace(/不作为(?:首帧|尾帧|关键帧)/g, "");
  if (/(?:picture\s*\d+|图片\s*\d*)/.test(notes)) {
    if (/(?:首帧|尾帧|关键帧|first frame|last frame|keyframe)/.test(pictureNotes)) add("keyframe completion");
    else add("reference generation");
  }
  if (/(?:video\s*\d+|视频\s*\d*)/.test(notes)) {
    const blocksEditing = /不(?:直接)?编辑|不.*续写|not (?:edit|continue)/.test(notes);
    if (!blocksEditing && /(?:直接编辑|编辑原视频|video editing|edited version)/.test(notes)) add("video editing");
    else if (!blocksEditing && /(?:续写|延续原视频|video continuation)/.test(notes)) add("video continuation");
    else add("reference generation");
  }
  if (/(?:audio\s*\d+|音频\s*\d*)/.test(notes)) {
    if (/不复制|只参考|without copying|timbre reference|audio reference/.test(notes)) add("audio reference");
    else if (/复制|复用|reuse|copy/.test(notes)) add("audio reuse");
    else add("audio reference");
  }
  if (!types.length) add("reference generation");
  return types;
}

export function normalizeRefIntermediate(value, { referenceNotes = "" } = {}) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  const currentSummary = typeof value.summary === "string" ? value.summary.trim() : "";
  const currentMatch = currentSummary.match(/^\[([^\]]+)\]\s*/);
  const currentTypes = currentMatch ? currentMatch[1].split(/\s*\+\s*/).filter(Boolean) : [];
  const hasValidTypes = currentTypes.length > 0 && currentTypes.every((type) => REF_TASK_TYPES.has(type));
  if (hasValidTypes) return { ...value };
  const body = currentSummary.replace(/^\[[^\]]+\]\s*/, "");
  const prefix = `[${inferredRefTaskTypes(referenceNotes).join(" + ")}]`;
  return { ...value, summary: body ? `${prefix} ${body}` : prefix };
}

export function alignmentInstruction(mode, durationSeconds, finalShot = 1) {
  if (mode === "T2VA") return "";
  if (mode === "I2VA") {
    return "For the target video, at 0.00 seconds into the target video, <Picture 1> (from [Shot 1]) is fully referenced.";
  }
  if (mode === "FL2VA") {
    return `How the reference pictures align with the target video — Picture 1 (from Shot 1) aligns with the 0.00-second mark of the target video; Picture 2 (from Shot ${Number(finalShot)}) aligns with the ${seconds(durationSeconds)}-second mark of the target video.`;
  }
  if (mode === "L2VA") {
    return `How the reference pictures align with the target video — <Picture 1> (from [Shot ${Number(finalShot)}]) aligns with the ${seconds(durationSeconds)}-second mark of the target video.`;
  }
  throw new Error(`Unsupported base mode: ${mode}`);
}

export function validateBaseIntermediate(value, expectedMode, { input = "" } = {}) {
  if (!BASE_MODES.has(expectedMode)) throw new Error(`Unsupported base mode: ${expectedMode}`);
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Model output must be an object");
  if (value.mode !== expectedMode) throw new Error(`Model mode ${value.mode} does not match user-selected mode ${expectedMode}`);
  const description = requireText(value.integrated_multimodal_description, "integrated_multimodal_description");
  const soundscape = requireText(value.overall_soundscape, "overall_soundscape");
  const music = requireText(value.non_diegetic_music, "non_diegetic_music");
  if (!/^\[Shot 1\]/.test(description)) throw new Error("integrated_multimodal_description must begin with [Shot 1]");
  requireDialogueBlocks(description, input);
  if (requiresNoMusic(input) && music !== "N/A") throw new Error("non_diegetic_music must be N/A when no music is requested");
  if (/background music|non-diegetic music/i.test(soundscape)) throw new Error("overall_soundscape must not contain background-music policy");
  return true;
}

export function assembleBaseH3({ mode, durationSeconds, finalShot = 1, content, input = "" }) {
  validateBaseIntermediate(content, mode, { input });
  const instruction = alignmentInstruction(mode, durationSeconds, finalShot);
  const fields = [
    `integrated_multimodal_description: ${content.integrated_multimodal_description.trim()}`,
    `overall_soundscape: ${content.overall_soundscape.trim()}`,
    `non_diegetic_music: ${content.non_diegetic_music.trim()}`,
  ];
  return instruction ? `${instruction}\n\n${fields.join("\n\n")}` : fields.join("\n\n");
}

const REF_FIELDS = [
  "subject_definitions",
  "summary",
  "retention_analysis",
  "detailed_description",
  "overall_soundscape",
  "non_diegetic_music",
];

export function validateRefIntermediate(value, { input = "", referenceNotes = "" } = {}) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Model output must be an object");
  for (const field of REF_FIELDS) requireText(value[field], field);
  const summaryMatch = value.summary.trim().match(/^\[([^\]]+)\]/);
  if (!summaryMatch) throw new Error("Ref2VA summary must begin with a square-bracketed task type");
  const taskTypes = summaryMatch[1].split(/\s*\+\s*/).filter(Boolean);
  if (!taskTypes.length || taskTypes.some((type) => !REF_TASK_TYPES.has(type))) {
    throw new Error("Ref2VA summary uses an unsupported task type");
  }

  const references = canonicalReferenceLabels(referenceNotes);
  const subjects = subjectLabels(value.subject_definitions);
  if (references.some((label) => /^<(?:Picture|Video)/.test(label)) && subjects.length === 0) {
    throw new Error("subject_definitions must define at least one <Subject N> for visual references");
  }
  requireLabels(value.subject_definitions, references, "subject_definitions");
  requireLabels(value.summary, subjects, "summary");
  requireLabels(value.retention_analysis, subjects, "retention_analysis");
  requireLabels(value.detailed_description, subjects, "detailed_description");

  for (const subject of subjects) {
    if (!new RegExp(`${escapeRegex(subject)}[\\s\\S]*?(?:${VISUAL_RETENTION_MARKERS})\\s*-`, "i").test(value.retention_analysis)) {
      throw new Error(`retention_analysis must assign a visual retention marker to ${subject}`);
    }
  }
  for (const audio of references.filter((label) => label.startsWith("<Audio"))) {
    if (!new RegExp(`${escapeRegex(audio)}[\\s\\S]*?(?:${AUDIO_RETENTION_MARKERS})\\s*-`, "i").test(value.retention_analysis)) {
      throw new Error(`retention_analysis must assign an audio relationship marker to ${audio}`);
    }
    if (![value.detailed_description, value.overall_soundscape, value.non_diegetic_music].some((field) => field.includes(audio))) {
      throw new Error(`an audible section must cite ${audio}`);
    }
  }

  if (!value.detailed_description.includes("[Shot 1]")) throw new Error("detailed_description must include [Shot 1]");
  requireDialogueBlocks(value.detailed_description, input);
  if (requiresNoMusic(input) && value.non_diegetic_music.trim() !== "N/A") {
    throw new Error("non_diegetic_music must be N/A when no music is requested");
  }
  if (/background music|non-diegetic music/i.test(value.overall_soundscape)) {
    throw new Error("overall_soundscape must not contain background-music policy");
  }
  return true;
}

export function assembleRefH3(content, context = {}) {
  const normalized = normalizeRefIntermediate(content, context);
  validateRefIntermediate(normalized, context);
  return REF_FIELDS.map((field) => `${field}:\n${normalized[field].trim()}`).join("\n\n");
}

export function validateFinalPrompt(mode, prompt, durationSeconds, finalShot = 1) {
  requireText(prompt, "prompt");
  if (mode === "Ref2VA") {
    let cursor = -1;
    for (const field of REF_FIELDS) {
      const next = prompt.indexOf(`${field}:`);
      if (next <= cursor) throw new Error(`Missing or out-of-order field: ${field}`);
      cursor = next;
    }
    return true;
  }
  const instruction = alignmentInstruction(mode, durationSeconds, finalShot);
  if (instruction && !prompt.startsWith(`${instruction}\n\n`)) throw new Error("Alignment instruction is not exact");
  const core = ["integrated_multimodal_description:", "overall_soundscape:", "non_diegetic_music:"];
  let cursor = instruction ? instruction.length : -1;
  for (const field of core) {
    const next = prompt.indexOf(field);
    if (next <= cursor) throw new Error(`Missing or out-of-order field: ${field}`);
    cursor = next;
  }
  return true;
}
