const $ = (selector) => document.querySelector(selector);
const task = $("#task");
const h3Only = [...document.querySelectorAll(".h3-only")];
const creativeOnly = [...document.querySelectorAll(".creative-only")];
const outlineOnly = [...document.querySelectorAll(".outline-only")];
const result = $("#result");
const status = $("#status");
const copy = $("#copy");
const convert = $("#convert");
const draftEditor = $("#draft-editor");
let copyValue = "";
let activeWorkspace = "creative";

const modeHelp = {
  T2VA: "只根据文字生成完整视频。",
  I2VA: "上传一张首帧，视频从这张画面继续发展。",
  FL2VA: "上传首帧和尾帧，生成两张画面之间的连续过程。",
  L2VA: "上传一张尾帧，生成前面的过程并落到这张画面。",
  Ref2VA: "综合使用图片、视频和音频，分别控制人物、场景、动作、镜头或声音。",
};

const stageDetails = {
  outline: {
    help: "把零散想法整理成完整的故事方向。",
    label: "想法或故事素材",
    placeholder: "例如：退休钟表匠发现修好的钟能重放一段被遗忘的声音……",
    button: "生成故事概要",
  },
  script: {
    help: "把已经确认的故事概要展开成场景和对白。",
    label: "已经确认的故事概要",
    placeholder: "粘贴已经确认的故事概要，再生成短剧本……",
    button: "生成短剧本",
  },
  storyboard: {
    help: "把已经确认的短剧本拆成可执行的镜头。",
    label: "已经确认的短剧本",
    placeholder: "粘贴已经确认的短剧本，再拆分镜……",
    button: "生成分镜",
  },
};

function syncModeHelp() {
  $("#mode-help").textContent = modeHelp[$("#mode").value] || "";
}

function syncCreativeStage() {
  if (activeWorkspace !== "creative") return;
  const stage = $("#creative-stage").value;
  const detail = stageDetails[stage];
  task.value = stage;
  $("#stage-help").textContent = detail.help;
  $("#input-label-text").textContent = detail.label;
  $("#input").placeholder = detail.placeholder;
  $("#generate").textContent = detail.button;
  for (const node of outlineOnly) node.classList.toggle("hidden", stage !== "outline");
}

function setWorkspace(workspace) {
  activeWorkspace = workspace;
  const isH3 = workspace === "h3";
  for (const button of document.querySelectorAll(".workspace-tab")) {
    const selected = button.dataset.workspace === workspace;
    button.classList.toggle("active", selected);
    button.setAttribute("aria-selected", String(selected));
  }
  for (const node of h3Only) node.classList.toggle("hidden", !isH3);
  for (const node of creativeOnly) node.classList.toggle("hidden", isH3);
  if (isH3) {
    task.value = "h3";
    $("#duration").value = 5;
    $("#input-label-text").textContent = "画面、动作和声音需求";
    $("#input").placeholder = "描述你想生成的视频画面、动作、镜头和声音……";
    $("#generate").textContent = "生成中文提示词";
    for (const node of outlineOnly) node.classList.add("hidden");
  } else {
    $("#duration").value = 30;
    syncCreativeStage();
  }
  copy.disabled = true;
  convert.disabled = true;
  copyValue = "";
  showResult("故事概要会以可读形式显示。中文视频提示词会先进入可编辑草稿，只有点击“转换为 H3 英文格式”后才会生成英文提交结构。");
}

function showDraft(text) {
  draftEditor.value = text;
  draftEditor.classList.remove("hidden");
  result.classList.add("hidden");
  $("#result-title").textContent = "中文提示词草稿（可编辑）";
}

function showResult(text, title = "结果") {
  result.textContent = text;
  draftEditor.classList.add("hidden");
  result.classList.remove("hidden");
  $("#result-title").textContent = title;
}

function commonPayload() {
  return {
    mode: $("#mode").value,
    durationSeconds: Number($("#duration").value),
    finalShot: Number($("#final-shot").value),
    referenceNotes: $("#reference-notes").value,
    endpoint: $("#endpoint").value,
  };
}

for (const button of document.querySelectorAll(".workspace-tab")) {
  button.addEventListener("click", () => setWorkspace(button.dataset.workspace));
}
$("#creative-stage").addEventListener("change", syncCreativeStage);
$("#mode").addEventListener("change", syncModeHelp);
setWorkspace("creative");
syncModeHelp();

$("#generate").addEventListener("click", async () => {
  const button = $("#generate");
  button.disabled = true;
  copy.disabled = true;
  convert.disabled = true;
  copyValue = "";
  status.textContent = task.value === "h3" ? "正在生成中文提示词草稿……" : "正在请求本地模型，请勿关闭窗口……";
  showResult("生成中");
  try {
    const response = await fetch("/api/generate", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        task: task.value,
        stage: task.value === "h3" ? "draft" : undefined,
        creativity: $("#creativity").value,
        input: $("#input").value,
        ...commonPayload(),
      }),
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || `HTTP ${response.status}`);
    if (task.value === "h3" && payload.stage === "draft") {
      copyValue = payload.readable;
      showDraft(payload.readable);
      status.textContent = "中文草稿已生成；确认或修改后再转换为 H3 英文格式";
      convert.disabled = false;
      copy.disabled = false;
      return;
    }
    copyValue = payload.readable || JSON.stringify(payload.structured, null, 2);
    showResult(copyValue);
    status.textContent = payload.readable ? "内容约束与事件链校验通过，可以复制" : "结构化生成完成";
    copy.disabled = false;
  } catch (error) {
    showResult(`未生成：${error.message}`);
    status.textContent = "失败；系统不会自动重试";
  } finally {
    button.disabled = false;
  }
});

convert.addEventListener("click", async () => {
  const editedDraft = draftEditor.value.trim();
  if (!editedDraft) {
    status.textContent = "中文提示词不能为空";
    return;
  }
  convert.disabled = true;
  copy.disabled = true;
  status.textContent = "正在把确认后的中文提示词转换为 H3 英文格式……";
  try {
    const response = await fetch("/api/generate", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ task: "h3", stage: "convert", input: editedDraft, ...commonPayload() }),
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || `HTTP ${response.status}`);
    copyValue = payload.finalPrompt;
    showResult(`校验通过：${payload.validated}\n\n${payload.finalPrompt}\n\n--- 结构化中间数据 ---\n${JSON.stringify(payload.structured, null, 2)}`, "H3 英文格式");
    status.textContent = "H3 结构与语义校验通过，可以复制";
    copy.disabled = false;
  } catch (error) {
    showResult(`转换失败：${error.message}`, "H3 英文格式转换结果");
    status.textContent = "转换失败；系统不会自动重试";
  }
});

copy.addEventListener("click", async () => {
  if (!draftEditor.classList.contains("hidden")) copyValue = draftEditor.value;
  await navigator.clipboard.writeText(copyValue);
  status.textContent = "已复制";
});
