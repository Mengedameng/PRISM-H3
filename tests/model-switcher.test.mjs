import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const repoRoot = path.resolve(import.meta.dirname, "..");
const scriptPath = path.join(repoRoot, "tools", "model-switcher", "Switch-PRISMH3MainModel.ps1");
let tempRoot;
let backendRoot;
let modelDir;
let sourceDir;

function writeFixture(filePath, branch) {
  const header = { __metadata__: { model_family: "minimax h3", branch } };
  for (let index = 0; index < 12; index += 1) {
    header[`blocks.${index}.attn.to_q.weight`] = { dtype: "F16", shape: [1], data_offsets: [0, 2] };
  }
  header["video_patch_proj.weight"] = { dtype: "F16", shape: [1], data_offsets: [0, 2] };
  header["audio_patch_proj.weight"] = { dtype: "F16", shape: [1], data_offsets: [0, 2] };
  const json = Buffer.from(JSON.stringify(header), "utf8");
  const output = Buffer.alloc(2048);
  output.writeBigInt64LE(BigInt(json.length), 0);
  json.copy(output, 8);
  writeFileSync(filePath, output);
}

function runSwitcher(...args) {
  const result = spawnSync("powershell.exe", [
    "-NoProfile",
    "-ExecutionPolicy", "Bypass",
    "-File", scriptPath,
    "-BackendRoot", backendRoot,
    "-MinimumModelBytes", "1024",
    "-SkipOfflineCheck",
    ...args,
  ], { encoding: "utf8" });
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  return result.stdout;
}

function branchFiles(branch) {
  return readdirSync(modelDir)
    .filter((name) => name.toLowerCase().includes(branch) && name.endsWith(".safetensors"));
}

function requireFsEntries(directory) {
  return readdirSync(directory);
}

before(() => {
  tempRoot = mkdtempSync(path.join(tmpdir(), "prism-h3-model-switcher-"));
  backendRoot = path.join(tempRoot, "backend");
  modelDir = path.join(backendRoot, "ComfyUI", "models", "diffusion_models");
  sourceDir = path.join(tempRoot, "sources");
  mkdirSync(modelDir, { recursive: true });
  mkdirSync(sourceDir, { recursive: true });
  writeFixture(path.join(modelDir, "minimax_h3_fl2va_official.safetensors"), "fl2va");
  writeFixture(path.join(modelDir, "minimax_h3_ref2va_official.safetensors"), "ref2va");
  writeFixture(path.join(sourceDir, "PinkCherry_h3_fl2va_int8.safetensors"), "fl2va");
  writeFixture(path.join(sourceDir, "Community_h3_ref2va_bf16.safetensors"), "ref2va");
});

after(() => {
  rmSync(tempRoot, { recursive: true, force: true });
});

test("FL2VA and Ref2VA switch and restore independently", () => {
  runSwitcher("-Action", "switch", "-Branch", "fl2va", "-ModelPath", path.join(sourceDir, "PinkCherry_h3_fl2va_int8.safetensors"));
  assert.match(branchFiles("fl2va")[0], /^minimax_h3_fl2va_prism_user_/);
  assert.deepEqual(branchFiles("ref2va"), ["minimax_h3_ref2va_official.safetensors"]);

  runSwitcher("-Action", "switch", "-Branch", "ref2va", "-ModelPath", path.join(sourceDir, "Community_h3_ref2va_bf16.safetensors"));
  assert.match(branchFiles("ref2va")[0], /^minimax_h3_ref2va_prism_user_/);

  runSwitcher("-Action", "restore", "-Branch", "fl2va");
  assert.deepEqual(branchFiles("fl2va"), ["minimax_h3_fl2va_official.safetensors"]);
  assert.match(branchFiles("ref2va")[0], /^minimax_h3_ref2va_prism_user_/);

  runSwitcher("-Action", "restore", "-Branch", "ref2va");
  assert.deepEqual(branchFiles("ref2va"), ["minimax_h3_ref2va_official.safetensors"]);

  const transactionFiles = [];
  const backupRoot = path.join(backendRoot, "ComfyUI", "models", "PRISM_MODEL_PROFILES", "backups");
  for (const branch of ["fl2va", "ref2va"]) {
    const branchRoot = path.join(backupRoot, branch);
    for (const directory of requireFsEntries(branchRoot)) {
      transactionFiles.push(path.join(branchRoot, directory, "transaction.json"));
    }
  }
  assert.equal(transactionFiles.length, 2);
  for (const transactionFile of transactionFiles) {
    assert.equal(JSON.parse(readFileSync(transactionFile, "utf8").replace(/^\uFEFF/, "")).state, "restored");
  }
});
