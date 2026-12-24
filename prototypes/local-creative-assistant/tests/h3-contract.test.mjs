import test from "node:test";
import assert from "node:assert/strict";
import { alignmentInstruction, assembleBaseH3, assembleRefH3, normalizeRefIntermediate, validateBaseIntermediate, validateFinalPrompt, validateRefIntermediate } from "../src/h3-contract.mjs";

const content = {
  mode: "T2VA",
  integrated_multimodal_description: "[Shot 1] A static shot frames a clockmaker at work.",
  overall_soundscape: "Clock ticks and quiet room tone.",
  non_diegetic_music: "N/A",
};

test("uses exact base-mode alignment instructions", () => {
  assert.equal(alignmentInstruction("T2VA", 5, 1), "");
  assert.equal(alignmentInstruction("I2VA", 5, 1), "For the target video, at 0.00 seconds into the target video, <Picture 1> (from [Shot 1]) is fully referenced.");
  assert.equal(alignmentInstruction("FL2VA", 8, 2), "How the reference pictures align with the target video — Picture 1 (from Shot 1) aligns with the 0.00-second mark of the target video; Picture 2 (from Shot 2) aligns with the 8.00-second mark of the target video.");
  assert.equal(alignmentInstruction("L2VA", 6, 3), "How the reference pictures align with the target video — <Picture 1> (from [Shot 3]) aligns with the 6.00-second mark of the target video.");
});

test("assembles and validates base prompts deterministically", () => {
  for (const mode of ["T2VA", "I2VA", "FL2VA", "L2VA"]) {
    const prompt = assembleBaseH3({ mode, durationSeconds: 5, finalShot: 1, content: { ...content, mode } });
    assert.equal(validateFinalPrompt(mode, prompt, 5, 1), true);
    assert.ok(prompt.indexOf("integrated_multimodal_description:") < prompt.indexOf("overall_soundscape:"));
    assert.ok(prompt.indexOf("overall_soundscape:") < prompt.indexOf("non_diegetic_music:"));
  }
});

test("rejects a model-selected mode that differs from the user selection", () => {
  assert.throws(() => assembleBaseH3({ mode: "I2VA", durationSeconds: 5, content }), /does not match user-selected mode/);
});

test("rejects base prompts without Shot 1 or exact no-music handling", () => {
  assert.throws(() => validateBaseIntermediate({ ...content, integrated_multimodal_description: "A cat types." }, "T2VA"), /begin with \[Shot 1\]/);
  assert.throws(() => validateBaseIntermediate({ ...content, non_diegetic_music: "None." }, "T2VA", { input: "无背景音乐" }), /must be N\/A/);
});

test("assembles Ref2VA fields in the fixed six-section order", () => {
  const ref = {
    subject_definitions: "<Subject 1> is the clockmaker in <Picture 1>.",
    summary: "[reference generation] The target follows <Subject 1>.",
    retention_analysis: "<Subject 1> (appears in [Shot 1]): fully_preserved - identity is retained.",
    detailed_description: "Cinematic live-action. [Shot 1] <Subject 1> repairs a clock.",
    overall_soundscape: "Clock ticks continue throughout.",
    non_diegetic_music: "N/A",
  };
  const prompt = assembleRefH3(ref);
  assert.equal(validateFinalPrompt("Ref2VA", prompt, 5), true);
});

test("rejects the Ref2VA false positive from the 0.1.1 baseline", () => {
  const failed = {
    subject_definitions: "A young woman with pink suit, ponytail, and slender build; a small lamb.",
    summary: "[Scene Composition] A woman reaches toward a lamb.",
    retention_analysis: "Picture 1: appearance. Video 1: motion. Audio 1: voice.",
    detailed_description: "A woman says softly in Chinese: '别怕，我在这里。' (Don't be afraid, I'm here.)",
    overall_soundscape: "Grass and breathing. No background music.",
    non_diegetic_music: "None.",
  };
  assert.throws(() => validateRefIntermediate(failed, {
    input: "女人说：“别怕，我在这里。” 无背景音乐。",
    referenceNotes: "Picture 1锁定人物；Video 1参考动作；Audio 1参考音色。",
  }), /unsupported task type/);
});

test("normalizes an invalid Ref2VA task prefix deterministically", () => {
  const normalized = normalizeRefIntermediate({ summary: "[Scene Composition] A woman reaches toward a lamb." }, {
    referenceNotes: "Picture 1不作为首帧，只锁定人物。Video 1不直接编辑或续写，只参考动作。Audio 1只参考音色，不复制信号。",
  });
  assert.equal(normalized.summary, "[reference generation + audio reference] A woman reaches toward a lamb.");
});

test("accepts a semantically complete Ref2VA contract", () => {
  const ref = {
    subject_definitions: "<Subject 1> is the woman whose appearance comes from <Picture 1>.\n<Subject 2> is the lamb whose approach motion comes from <Video 1>.\n<Audio 1> is the voice-timbre reference for <Subject 1> (S1).",
    summary: "[reference generation + audio reference] <Subject 1> reaches toward <Subject 2> while <Audio 1> guides her voice timbre.",
    retention_analysis: "<Subject 1> (appears in [Shot 1]): fully_preserved - identity and clothing are retained.\n<Subject 2> (appears in [Shot 1]): fully_preserved - the approach motion is retained.\n<Audio 1>: reference - only its voice timbre and measured delivery are referenced.",
    detailed_description: "Cinematic live-action. [Shot 1] <Subject 1> (S1) reaches toward <Subject 2> and says: <d>[Chinese] 别怕，我在这里。</d> Her delivery follows <Audio 1> without copying its signal.",
    overall_soundscape: "Grass rustles and the lamb breathes softly.",
    non_diegetic_music: "N/A",
  };
  assert.equal(validateRefIntermediate(ref, {
    input: "女人说：“别怕，我在这里。” 无背景音乐。",
    referenceNotes: "Picture 1锁定人物；Video 1参考动作；Audio 1参考音色。",
  }), true);
});
