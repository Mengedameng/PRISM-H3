import assert from "node:assert/strict";
import test from "node:test";
import http from "node:http";
import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import ts from "typescript";

const template = JSON.parse((await readFile(new URL("../lib/face-refine/template.json", import.meta.url), "utf8")).replace(/^\uFEFF/, ""));
const source = (await readFile(new URL("../lib/face-refine/workflow.ts", import.meta.url), "utf8")).replace('import template from "./template.json";', `const template = ${JSON.stringify(template)};`);
const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
const { faceReadiness, buildFaceWorkflow, validFaceInput, appendAutomaticFaceRefine, buildFaceBatchWorkflow, advancedFaceReadiness, validateFaceBatch } = await import(`data:text/javascript;base64,${Buffer.from(js).toString("base64")}`);
const info = Object.fromEntries(Object.values(template).map(node => [node.class_type, { input: { required: {} } }]));
for (const [id, input] of [["3", "detector"], ["5", "unet_name"], ["6", "lora_name"], ["7", "clip_name"], ["8", "vae_name"], ["9", "vae_name"]]) {
  const fields = info[template[id].class_type].input.required;
  fields[input] ??= [[]]; fields[input][0].push(template[id].inputs[input]);
}

test("readiness detects missing nodes, model choices and detector independently", () => {
  assert.equal(faceReadiness(info).available, true);
  for (const node of Object.keys(info)) {
    const broken = structuredClone(info); delete broken[node];
    assert.equal(faceReadiness(broken).available, false, node);
  }
  const broken = structuredClone(info); broken.H3FaceTrackCrop.input.required.detector = [[]];
  assert.ok(faceReadiness(broken).missing.includes("人脸检测模型"));
});

test("workflow preserves measured crop chain, source timing/audio and separate output", () => {
  const graph = buildFaceWorkflow({ video: "uploads/a.mp4", image: "uploads/id.png", prompt: "测试人物", denoise: 0.25, seed: 123 }, faceReadiness(info).models);
  assert.equal(graph["1"].inputs.file, "uploads/a.mp4");
  assert.equal(graph["4"].inputs.image, "uploads/id.png");
  assert.equal(graph["15"].inputs.denoise, 0.25);
  assert.equal(graph["17"].inputs.noise_seed, 123);
  for (const id of ["3", "11", "12", "13", "18", "19", "20", "21"]) assert.deepEqual(graph[id], template[id]);
  assert.deepEqual(graph["21"].inputs.fps, ["2", 2]);
  assert.deepEqual(graph["21"].inputs.audio, ["2", 1]);
  assert.match(graph["22"].inputs.filename_prefix, /^PRISM_H3_FACE_REFINE_/);
  assert.notEqual(graph["22"].inputs.filename_prefix, buildFaceWorkflow({ video: "a.mp4", image: "i.png", prompt: "x", denoise: 0.4, seed: 42 }, faceReadiness(info).models)["22"].inputs.filename_prefix);
});

test("input paths reject absolute paths, traversal, separators and wrong media", () => {
  for (const input of ["../a.mp4", "/a.mp4", "C:/a.mp4", "a\\b.mp4", "a/../b.mp4", "a//b.mp4", "a.exe", "a\0.mp4"]) assert.equal(validFaceInput(input, ["mp4"]), false, input);
  assert.equal(validFaceInput("h3-local-console/source.mp4", ["mp4"]), true);
});

test("automatic stage consumes completed video, picks its face reference and keeps the original output", () => {
  assert.equal(faceReadiness(info, true).available, false);
  assert.ok(faceReadiness(info, true).missing.includes("ImageFromBatch"));
  assert.equal(faceReadiness({ ...info, ImageFromBatch: {} }, true).available, true);
  const graph = { "16": { class_type: "CreateVideo", inputs: { images: ["14", 0], audio: ["15", 0], fps: 24 } }, "17": { class_type: "SaveVideo", inputs: { video: ["16", 0] } } };
  const original = structuredClone(graph);
  appendAutomaticFaceRefine(graph, faceReadiness(info).models, 123);
  assert.deepEqual(graph["17"], original["17"]);
  assert.deepEqual(graph.face_2.inputs.video, ["16", 0]);
  assert.equal(graph.face_4.class_type, "ImageFromBatch");
  assert.deepEqual(graph.face_4.inputs, { image: ["face_3", 0], batch_index: 0, length: 1 });
  assert.deepEqual(graph.face_10.inputs["ref_images.ref_image_1"], ["face_4", 0]);
  assert.deepEqual(graph.face_21.inputs.audio, ["face_2", 1]);
  assert.equal(graph.face_17.inputs.noise_seed, 123);
  assert.ok(!graph.face_1);
  const visiting = new Set(); const visited = new Set();
  function walk(id) {
    assert.ok(!visiting.has(id), `cycle at ${id}`);
    if (visited.has(id) || !graph[id]) return;
    visiting.add(id);
    for (const value of Object.values(graph[id].inputs)) if (Array.isArray(value)) {
      if (id.startsWith("face_")) assert.ok(graph[value[0]], `broken link ${id} -> ${value[0]}`);
      walk(value[0]);
    }
    visiting.delete(id); visited.add(id);
  }
  walk("face_22");
});

test("production API validates before submission and separates face history from generation", async () => {
  let available = true; let submissions = 0; let graph; let metadata;
  let mode = "pending";
  const mock = http.createServer(async (req, res) => {
    const chunks = []; for await (const chunk of req) chunks.push(chunk);
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks)) : {};
    res.setHeader("Content-Type", "application/json");
    const prompt = [1, "face-test-id", graph, { h3_local_console: metadata }];
    if (req.url === "/object_info") return res.end(JSON.stringify(available ? info : {}));
    if (req.url === "/prism_face_refine/capabilities") return res.end(JSON.stringify({ ok: true, available: true }));
    if (req.url === "/h3_facerefine/scan") return res.end(JSON.stringify({ shots: [{ faces: 2, frame: 3, boxes: [[0,0,.3,.3],[.5,0,.8,.3]], jpg: "preview", segment: [0,22] }], frames: 22, fps: 24 }));
    if (req.url === "/prompt") { submissions++; graph = body.prompt; metadata = body.extra_data.h3_local_console; return res.end(JSON.stringify({ prompt_id: "face-test-id" })); }
    if (req.url === "/queue") return res.end(JSON.stringify({ queue_running: mode === "running" && graph ? [prompt] : [], queue_pending: mode === "pending" && graph ? [prompt] : [] }));
    if (req.url.startsWith("/history")) {
      const outputs = metadata?.faceStages?.length ? Object.fromEntries(metadata.faceStages.filter((_, i) => mode === 'success' || mode === 'error' && i === 0).map(stage => [stage.saveNode, { images: [{ filename: stage.id + '.mp4', type: 'output' }] }])) : metadata?.auto_face_refine ? { "17": { images: [{ filename: "original.mp4", type: "output" }] }, ...(mode === "success" ? { face_22: { images: [{ filename: "refined.mp4", type: "output" }] } } : {}) } : mode === "success" ? { "22": { images: [{ filename: "refined.mp4", subfolder: "", type: "output" }] } } : {};
      return res.end(JSON.stringify(graph && ["success", "error"].includes(mode) ? { "face-test-id": { prompt, outputs, status: { completed: true, status_str: mode, messages: mode === "error" ? [["execution_error", { exception_message: "test failure" }]] : [["execution_success", {}]] } } } : {}));
    }
    res.end("{}");
  });
  await new Promise(resolve => mock.listen(0, "127.0.0.1", resolve));
  const reserve = http.createServer(); await new Promise(resolve => reserve.listen(0, "127.0.0.1", resolve));
  const port = reserve.address().port; await new Promise(resolve => reserve.close(resolve));
  let log = "";
  const child = spawn(process.execPath, ["dist/standalone/server.js"], { cwd: new URL("..", import.meta.url), env: { ...process.env, HOST: "127.0.0.1", PORT: String(port), COMFY_URL: `http://127.0.0.1:${mock.address().port}` }, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
  child.stdout.on("data", chunk => log += chunk); child.stderr.on("data", chunk => log += chunk);
  const base = `http://127.0.0.1:${port}`;
  try {
    let started = false;
    for (let i = 0; i < 80; i++) { try { if ((await fetch(base)).ok) { started = true; break; } } catch {} await new Promise(resolve => setTimeout(resolve, 250)); }
    assert.ok(started, log);
    const post = body => fetch(`${base}/api/face-refine`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const valid = { video: "h3-local-console/source.mp4", image: "h3-local-console/id.png", prompt: "测试提示词", denoise: 0.4, seed: 42 };
    for (const patch of [{ video: "../bad.mp4" }, { image: "x.exe" }, { image: null }, { denoise: 9 }, { seed: -1 }, { seed: 1.5 }, { prompt: 12 }]) assert.equal((await post({ ...valid, ...patch })).status, 400);
    assert.equal(submissions, 0);
    available = false; assert.equal((await post(valid)).status, 409); assert.equal(submissions, 0);
    available = true; assert.equal((await post(valid)).status, 200); assert.equal(submissions, 1);
    assert.equal(metadata.operation, "face-refine");
    for (const state of ["pending", "running", "success", "error"]) {
      mode = state;
      const response = await (await fetch(`${base}/api/face-refine`)).json();
      assert.equal(response.items[0].state, state);
      if (state === "success") assert.equal(response.items[0].filename, "refined.mp4");
      if (state === "error") assert.equal(response.items[0].error, "test failure");
    }
    const history = await (await fetch(`${base}/api/history`)).json();
    assert.ok(!history.items?.some(item => item.promptId === "face-test-id"));
    assert.equal(submissions, 1);
    // Exercise the shipped scanner, signed manual selections, single submission and partial history.
    info.H3FaceSelect = { input: { required: { select: [['manual', 'identity_reference']], confirmed_pick: ['STRING'] }, optional: { identity_reference: ['IMAGE'], cut_detection: ['STRING'] } } };
    info.H3FaceTrackCrop.input.optional = { face_pick: ['H3FACEPICK'], identity_track: ['BOOLEAN'], identity_reference: ['IMAGE'] };
    info.SaveVideo.output = ['VIDEO']; info.PRISMFaceAudio = {}; info.ImageFromBatch = {};
    const person = (id, picks) => ({ id, name: id, image: 'id.png', prompt: '保留人物表情', seed: 1, denoise: .25, selection: 'manual', identityTrack: true, picks });
    const batch = { video: 'source.mp4', cutDetection: true, subjects: [person('A', [0]), person('B', [1])] };
    mode = 'success';
    const scan = await (await fetch(base + '/api/face-refine/scan', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(batch) })).json();
    assert.ok(scan.scanToken, JSON.stringify(scan));
    assert.equal(submissions, 1, 'scan never submits inference');
    assert.equal((await post(batch)).status, 400, 'unreviewed manual selection rejected');
    assert.equal((await post({ ...batch, scanToken: scan.scanToken, video: 'changed.mp4' })).status, 400);
    assert.equal((await post({ ...batch, scanToken: scan.scanToken, subjects: [person('A', [0]), person('B', [0])] })).status, 400);
    assert.equal((await post({ ...batch, scanToken: scan.scanToken })).status, 200);
    assert.equal(submissions, 2, 'two people in one backend job');
    assert.deepEqual(graph.person_1_3.inputs.images, ['person_0_25', 0]);
    assert.deepEqual(graph.person_0_25.inputs.video, ['person_0_22', 0]);
    mode = 'error';
    const partial = (await (await fetch(base + '/api/face-refine')).json()).items[0];
    assert.equal(partial.state, 'error'); assert.equal(partial.partial, true);
    assert.equal(partial.filename, 'A.mp4'); assert.equal(partial.completedSubjects, 1);
    mode = 'success';
    const complete = (await (await fetch(base + '/api/face-refine')).json()).items[0];
    assert.equal(complete.filename, 'B.mp4'); assert.equal(complete.partial, false);
    assert.equal(complete.completedSubjects, 2);
    const automatic = { ...batch, subjects: [{ ...person('A', []), image: '', prompt: '', selection: 'largest_face' }] };
    assert.equal((await post(automatic)).status, 200, 'original video alone is sufficient');
    assert.equal(submissions, 3);
    assert.equal(graph.person_0_4.class_type, 'ImageFromBatch');
    assert.deepEqual(graph.person_0_4.inputs.image, ['person_0_3', 0]);
    assert.match(graph.person_0_10.inputs.prompt, /自然皮肤质感/);
    const manualDefaults = { ...batch, scanToken: scan.scanToken, subjects: batch.subjects.map(s => ({ ...s, image: '', prompt: '', referenceFrame: 999 })) };
    assert.equal((await post(manualDefaults)).status, 200, 'manual selection needs only the confirmed faces');
    assert.equal(submissions, 4);
    assert.equal(graph.person_1_4.class_type, 'ImageFromBatch');
    assert.equal(graph.person_1_4.inputs.batch_index, 3, 'reference frame comes from signed scan, not client');
    assert.equal((await post({ ...automatic, subjects: [{ ...automatic.subjects[0], selection: 'identity' }] })).status, 400);
    delete info.ImageFromBatch;
    assert.equal((await post(automatic)).status, 409, 'missing extraction node cannot reach inference');
    assert.equal(submissions, 4);
    submissions = 1;
    // Exercise the real generation endpoint, not a client-side follow-up.
    info.MiniMaxH3ImageToVideo = {};
    info.UNETLoader.input.required.unet_name[0].push("minimax_h3_fl2va_pruned_int8_convrot.safetensors");
    const generate = autoFaceRefine => fetch(`${base}/api/generate`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mode: "text", prompt: "人物微笑", resolution: "480p", seconds: 1, steps: 20, seed: 42, spectrum: false, title: "自动精修测试", cropDelivery: false, autoFaceRefine }) });
    assert.equal((await generate(true)).status, 409);
    assert.equal(submissions, 1);
    info.ImageFromBatch = {};
    assert.equal((await generate(true)).status, 200);
    assert.equal(submissions, 2);
    assert.equal(metadata.auto_face_refine, true);
    assert.equal(graph.face_4.class_type, "ImageFromBatch");
    mode = "success";
    let generated = await (await fetch(`${base}/api/history`)).json();
    assert.equal(generated.items[0].autoFaceRefine, true);
    assert.equal(generated.items[0].filename, "refined.mp4");
    assert.equal(generated.items[0].accelerationModel, "none");
    assert.equal(generated.items[0].steps, 20);
    assert.deepEqual(generated.items[0].outputVariants.map(item => item.label), ["精修前原片", "人脸精修版"]);
    mode = "error";
    generated = await (await fetch(`${base}/api/history`)).json();
    assert.equal(generated.items[0].status, "error");
    assert.equal(generated.items[0].filename, "original.mp4");
    assert.equal(generated.items[0].outputVariants.length, 1);
    assert.equal((await generate(false)).status, 200);
    assert.ok(!graph.face_22);
    assert.equal(submissions, 3);
  } finally { child.kill(); mock.closeAllConnections(); await new Promise(resolve => mock.close(resolve)); }
});

test('default and manual refinement extract cropped references without cycles and preserve source timing/audio', () => {
  for (const selection of ['largest_face', 'manual']) {
    const subjects = [{ id: 'A', name: '人物 1', denoise: .25, seed: 1, selection, identityTrack: true, picks: [0], referenceFrame: selection === 'manual' ? 3 : 0 }];
    const { workflow: graph } = buildFaceBatchWorkflow({ video: 'source.mp4', cutDetection: true, subjects }, faceReadiness(info).models);
    assert.equal(graph.person_0_4.class_type, 'ImageFromBatch');
    assert.equal(graph.person_0_4.inputs.batch_index, subjects[0].referenceFrame);
    assert.deepEqual(graph.person_0_4.inputs.image, ['person_0_3', 0]);
    assert.match(graph.person_0_10.inputs.prompt, /头部朝向、眼神、表情与嘴部动作/);
    assert.deepEqual(graph.person_0_21.inputs.fps, ['person_0_2', 2]);
    assert.deepEqual(graph.person_0_21.inputs.audio, ['person_0_2', 1]);
    const visiting = new Set(), seen = new Set();
    function walk(id) { assert.ok(graph[id], 'missing ' + id); assert.ok(!visiting.has(id), 'cycle ' + id); if (seen.has(id)) return; visiting.add(id); for (const value of Object.values(graph[id].inputs)) if (Array.isArray(value)) walk(value[0]); visiting.delete(id); seen.add(id); }
    for (const id of Object.keys(graph)) walk(id);
    assert.throws(() => validateFaceBatch({ video: 'source.mp4', cutDetection: true, subjects: [{ ...subjects[0], selection: 'identity' }] }), /参考图/);
  }
});


test('multi-person graph is acyclic, ordered, preserves audio and separates references', () => {
  const subjects = ['A','B'].map((name, i) => ({ id: name, name, image: name + '.png', image2: i ? 'wardrobe.png' : '', prompt: name, denoise: .25, seed: i, selection: i ? 'manual' : 'identity', picks: [1,-1], identityTrack: true }));
  const { workflow: g, stages } = buildFaceBatchWorkflow({ video: 'source.mp4', cutDetection: true, subjects }, faceReadiness(info).models);
  assert.equal(stages.length, 2);
  assert.deepEqual(g.person_1_20.inputs.base_images, ['person_0_25',0]);
  assert.deepEqual(g.person_1_21.inputs.audio, ['person_0_2',1]);
  assert.deepEqual(g.person_1_21.inputs.fps, ['person_0_2',2]);
  assert.deepEqual(g.person_0_23.inputs.identity_reference, ['person_0_4',0]);
  assert.equal(g.person_1_23.inputs.confirmed_pick, '1,-1');
  assert.deepEqual(g.person_1_10.inputs['ref_images.ref_image_2'], ['person_1_24',0]);
  assert.equal(g.person_1_4.inputs.image, 'B.png');
  const seen = new Set(), visiting = new Set();
  function walk(id) { assert.ok(g[id], 'missing '+id); assert.ok(!visiting.has(id), 'cycle '+id); if(seen.has(id)) return; visiting.add(id); for(const value of Object.values(g[id].inputs)) if(Array.isArray(value)) walk(value[0]); visiting.delete(id); seen.add(id); }
  for(const id of Object.keys(g)) walk(id);
  assert.throws(() => validateFaceBatch({ video: 'source.mp4', cutDetection: true, subjects: [{...subjects[0], selection: 'largest_face'}, subjects[1]] }), /多人/);
  assert.throws(() => validateFaceBatch({ video: 'source.mp4', cutDetection: true, subjects: [{...subjects[0], identityTrack: false}] }), /追踪/);
  const broken = structuredClone(info); delete broken.SaveVideo.output;
  assert.equal(advancedFaceReadiness(broken).advancedAvailable, false);
});

test('refinement acceleration shares source detection while preserving each subject and stage outputs', () => {
  const capable = structuredClone(info);
  capable.MiniMaxH3MemoryEfficientSageAttentionPatch = {input:{required:{model:['MODEL']}}};
  capable.PRISMFaceDetect = {};
  capable.H3FaceSelect = {input:{optional:{shared_detection:['H3FACEDETECTION']}}};
  const models = faceReadiness(capable).models;
  assert.equal(models.sageAttention, true);
  assert.equal(models.sharedDetection, true);
  const subjects = [0,1,2].map(i => ({id:'p'+i,name:'人物 '+(i+1),selection:'manual',picks:[i,-1],identityTrack:true,denoise:.25,seed:37}));
  const config = {video:'source.mp4',cutDetection:true,subjects};
  const old = buildFaceBatchWorkflow(config, {...models,sageAttention:false,sharedDetection:false});
  const {workflow:g,stages} = buildFaceBatchWorkflow(config, models);
  assert.equal(Object.values(g).filter(n=>n.class_type==='PRISMFaceDetect').length, 1);
  assert.equal(Object.values(g).filter(n=>n.class_type==='LoadVideo').length, 1);
  assert.deepEqual(stages,old.stages);
  for(let i=0;i<3;i++) {
    const p='person_'+i+'_';
    assert.deepEqual(g[p+'23'].inputs.shared_detection, ['shared_detection',0]);
    assert.equal(g[p+'23'].inputs.confirmed_pick, i+',-1');
    assert.deepEqual(g[p+'12'].inputs.model, [p+'27',0]);
    assert.equal(g[p+'27'].class_type,'MiniMaxH3MemoryEfficientSageAttentionPatch');
    assert.deepEqual(g[p+'15'],old.workflow[p+'15']);
    assert.deepEqual(g[p+'3'],old.workflow[p+'3']);
    assert.deepEqual(g[p+'20'],old.workflow[p+'20']);
    assert.deepEqual(g[p+'21'],old.workflow[p+'21']);
    assert.deepEqual(g[p+'17'],old.workflow[p+'17']);
  }
  const visited=new Set(),active=new Set();
  function walk(id){assert.ok(g[id],id);assert.ok(!active.has(id),'cycle '+id);if(visited.has(id))return;active.add(id);for(const v of Object.values(g[id].inputs))if(Array.isArray(v))walk(v[0]);active.delete(id);visited.add(id);}
  for(const id of Object.keys(g))walk(id);
  delete capable.H3FaceSelect.input.optional.shared_detection;
  assert.equal(faceReadiness(capable).models.sharedDetection,false);
});
