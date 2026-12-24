const noMarkdown = "Return only JSON matching the supplied schema. Do not use markdown fences or add commentary.";

const text = { type: "string", minLength: 1 };

const commonSystem = `You are the structured content engine inside PRISM H3's local Chinese creative assistant. ${noMarkdown}`;

const baseH3Rules = `Write production-ready MiniMax H3 prompt content, not a plot summary. integrated_multimodal_description must begin with [Shot 1]. Establish the style, composition, subject identity and initial staging, then describe every visible action in causal playback order. Put each synchronized physical sound or spoken line at the exact action where it occurs; overall_soundscape contains only persistent ambience and a concise whole-video sound summary. Preserve user dialogue verbatim inside <d>[Language] ...</d> and never translate or paraphrase it. Use N/A exactly when the user requests no non-diegetic music. Do not repeat dialogue in overall_soundscape.`;

const refH3Rules = `Follow the official Ref2VA six-section semantics. subject_definitions must use stable angle-bracket labels such as <Subject 1>, <Picture 1>, <Video 1>, and <Audio 1>; cite every supplied reference label and state exactly what it controls. summary must begin with one or more of these exact task types joined by " + ": keyframe completion, reference generation, video editing, video continuation, audio reuse, audio reference. retention_analysis must use the fixed visual markers fully_preserved, partially_preserved, attribute_transfer, or weak_reference, and the fixed audio markers fully_copy, partially_copy, reference, or weak_reference. detailed_description must include [Shot 1], use the same labels, describe actions and sounds in playback order, and preserve user dialogue verbatim inside <d>[Language] ...</d> without translation. Use N/A exactly when there is no non-diegetic music. Never invent an appearance feature that the user or a supplied reference note did not provide.`;

const schemas = {
  script: {
    name: "short_script",
    schema: {
      type: "object",
      additionalProperties: false,
      required: ["title", "duration_seconds", "scenes"],
      properties: {
        title: text,
        duration_seconds: { type: "integer", minimum: 5, maximum: 300 },
        scenes: {
          type: "array",
          minItems: 1,
          maxItems: 12,
          items: {
            type: "object",
            additionalProperties: false,
            required: ["scene_no", "duration_seconds", "location", "action", "dialogue"],
            properties: {
              scene_no: { type: "integer", minimum: 1 },
              duration_seconds: { type: "integer", minimum: 1 },
              location: text,
              action: text,
              dialogue: { type: "array", maxItems: 12, items: text },
            },
          },
        },
      },
    },
  },
  storyboard: {
    name: "storyboard",
    schema: {
      type: "object",
      additionalProperties: false,
      required: ["title", "total_duration_seconds", "shots"],
      properties: {
        title: text,
        total_duration_seconds: { type: "integer", minimum: 5, maximum: 300 },
        shots: {
          type: "array",
          minItems: 1,
          maxItems: 30,
          items: {
            type: "object",
            additionalProperties: false,
            required: ["shot_no", "duration_seconds", "shot_size", "visual", "camera", "sound"],
            properties: {
              shot_no: { type: "integer", minimum: 1 },
              duration_seconds: { type: "integer", minimum: 1 },
              shot_size: text,
              visual: text,
              camera: text,
              sound: text,
            },
          },
        },
      },
    },
  },
};

const creativityInstructions = {
  faithful: "Faithful expansion: preserve every source event exactly and in order. Add only concrete sensory detail, action continuity, and emotion that do not create a new character, location, disaster, rescue, fight, reversal, or outcome. added_elements must be an empty array.",
  balanced: "Moderate creation: preserve every source event exactly and in order. You may add up to three minor connective details, but no new major reversal or outcome. List every addition in added_elements.",
  free: "Free creation: preserve every source event exactly and in order, but you may add up to six creative developments. List every addition in added_elements.",
};

function outlineDefinition(creativity) {
  const maxAdded = creativity === "faithful" ? 0 : creativity === "balanced" ? 3 : 6;
  return {
    name: `creative_outline_${creativity}`,
    schema: {
      type: "object",
      additionalProperties: false,
      required: ["title", "logline", "theme", "characters", "source_event_chain", "beat_expansions", "ending", "added_elements"],
      properties: {
        title: text,
        logline: text,
        theme: text,
        characters: { type: "array", minItems: 1, maxItems: 6, items: text },
        source_event_chain: { type: "array", minItems: 1, maxItems: 12, items: text },
        beat_expansions: { type: "array", minItems: 1, maxItems: 12, items: text },
        ending: text,
        added_elements: { type: "array", maxItems: maxAdded, items: text },
      },
    },
  };
}

function responseFormat(name, schema) {
  return { type: "json_schema", json_schema: { name, strict: true, schema } };
}

export function buildCreativeRequest(task, input, durationSeconds, { creativity = "faithful", sourceEvents = [] } = {}) {
  const definition = task === "outline" ? outlineDefinition(creativity) : schemas[task];
  if (!definition) throw new Error(`Unsupported creative task: ${task}`);
  const durationLine = durationSeconds ? ` Target duration: ${durationSeconds} seconds.` : "";
  if (task === "outline") {
    if (!creativityInstructions[creativity]) throw new Error(`Unsupported creativity mode: ${creativity}`);
    const numberedEvents = sourceEvents.map((event, index) => `${index + 1}. ${event}`).join("\n");
    return {
      messages: [
        {
          role: "system",
          content: `${commonSystem} Write all user-facing content in Simplified Chinese. ${creativityInstructions[creativity]} Copy source_event_chain items character-for-character from the mandatory event chain. Produce exactly one beat_expansions item for each source event, in the same order. Do not merge, omit, reorder, or replace source events. Do not put time ranges in the model output; the application assigns them deterministically.`,
        },
        {
          role: "user",
          content: `Original idea:\n${input.trim()}\n\nMandatory event chain — copy each line exactly and preserve this order:\n${numberedEvents}\n\nTarget duration: ${Number(durationSeconds)} seconds.`,
        },
      ],
      response_format: responseFormat(definition.name, definition.schema),
    };
  }
  return {
    messages: [
      { role: "system", content: `${commonSystem} Write all user-facing content in Simplified Chinese.` },
      { role: "user", content: `${input.trim()}${durationLine}` },
    ],
    response_format: responseFormat(definition.name, definition.schema),
  };
}

function baseH3Schema(mode) {
  return {
    type: "object",
    additionalProperties: false,
    required: ["mode", "integrated_multimodal_description", "overall_soundscape", "non_diegetic_music"],
    properties: {
      mode: { type: "string", enum: [mode] },
      integrated_multimodal_description: text,
      overall_soundscape: text,
      non_diegetic_music: text,
    },
  };
}

function chineseH3DraftSchema(mode) {
  return {
    type: "object",
    additionalProperties: false,
    required: ["mode", "basic_setting", "sound_policy", "visual_style", "execution", "negative_terms"],
    properties: {
      mode: { type: "string", enum: [mode] },
      basic_setting: text,
      sound_policy: text,
      visual_style: text,
      execution: text,
      negative_terms: text,
    },
  };
}

export function buildChineseH3DraftRequest({ mode, input, durationSeconds, referenceNotes = "" }) {
  if (!["T2VA", "I2VA", "FL2VA", "L2VA", "Ref2VA"].includes(mode)) throw new Error(`Unsupported H3 mode: ${mode}`);
  const referenceContext = referenceNotes.trim() ? `\n用户提供的参考素材及职责：\n${referenceNotes.trim()}` : "";
  return {
    messages: [
      {
        role: "system",
        content: `${commonSystem} 你正在生成供用户审核和编辑的中文视频提示词草稿，不是最终英文H3提交格式。所有字段内容必须使用简体中文。严格分工：basic_setting只写输出、世界、时间、主体身份、服装、道具关系和稳定事实；sound_policy只写全局声音策略，默认无背景音乐、无对白、无旁白，具体同步声放入execution；visual_style只写光线、色彩、曝光、材质、真实感和摄影风格；execution用一个按播放顺序的执行时间线写可见状态、动作因果、镜头变化、逐字对白和同步声，简单4至6秒镜头使用约3至5个节拍；negative_terms只保留约5至8个最高风险失败项。不要输出英文H3字段名，不要翻译成英文，不要使用T2VA、I2VA、FL2VA、L2VA、Ref2VA这些内部缩写作为面向用户的标题。保留用户给出的对白原文。`,
      },
      {
        role: "user",
        content: `用户选择的内部模式：${mode}\n建议时长：${Number(durationSeconds)}秒\n创作需求：\n${input.trim()}${referenceContext}`,
      },
    ],
    response_format: responseFormat(`h3_chinese_draft_${mode.toLowerCase()}`, chineseH3DraftSchema(mode)),
  };
}

const refSchema = {
  type: "object",
  additionalProperties: false,
  required: ["subject_definitions", "summary", "retention_analysis", "detailed_description", "overall_soundscape", "non_diegetic_music"],
  properties: {
    subject_definitions: text,
    summary: text,
    retention_analysis: text,
    detailed_description: text,
    overall_soundscape: text,
    non_diegetic_music: text,
  },
};

export function buildH3Request({ mode, input, durationSeconds, referenceNotes = "" }) {
  if (!["T2VA", "I2VA", "FL2VA", "L2VA", "Ref2VA"].includes(mode)) throw new Error(`Unsupported H3 mode: ${mode}`);
  const referenceContext = referenceNotes.trim() ? `\nReference notes supplied by the user:\n${referenceNotes.trim()}` : "";
  if (mode === "Ref2VA") {
    return {
      messages: [
        {
          role: "system",
          content: `${commonSystem} The user has selected Ref2VA. Write all six values in English except dialogue, lyrics, and visible text, which retain their source language. ${refH3Rules}`,
        },
        { role: "user", content: `Target duration: ${Number(durationSeconds).toFixed(2)} seconds.\nCreative intent:\n${input.trim()}${referenceContext}` },
      ],
      response_format: responseFormat("h3_ref2va_intermediate", refSchema),
    };
  }
  return {
    messages: [
      {
        role: "system",
        content: `${commonSystem} The user has already selected ${mode}; never select another mode. Write the three production field values in concise English. ${baseH3Rules} Do not emit alignment instructions or field labels; the application adds them deterministically.`,
      },
      { role: "user", content: `Target duration: ${Number(durationSeconds).toFixed(2)} seconds.\nCreative intent:\n${input.trim()}${referenceContext}` },
    ],
    response_format: responseFormat(`h3_${mode.toLowerCase()}_intermediate`, baseH3Schema(mode)),
  };
}
