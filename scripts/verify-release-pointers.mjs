import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(scriptDir, "..");
const manifestPath = path.join(projectRoot, ".ai-pm", "CURRENT_RELEASE_POINTERS.json");
const verifyHashes = process.argv.includes("--hash");

function fail(message) {
  console.error(`[release-pointers] FAIL: ${message}`);
  process.exitCode = 1;
}

function resolveArtifact(artifact) {
  if (artifact.path_type === "absolute") return path.resolve(artifact.path);
  if (artifact.path_type !== "project-relative") {
    throw new Error(`unsupported path_type for ${artifact.label}: ${artifact.path_type}`);
  }
  const resolved = path.resolve(projectRoot, artifact.path);
  const rootPrefix = `${projectRoot}${path.sep}`.toLowerCase();
  if (resolved.toLowerCase() !== projectRoot.toLowerCase() && !resolved.toLowerCase().startsWith(rootPrefix)) {
    throw new Error(`project-relative path escapes project root: ${artifact.path}`);
  }
  return resolved;
}

function sha256(filePath) {
  const hash = createHash("sha256");
  hash.update(readFileSync(filePath));
  return hash.digest("hex").toUpperCase();
}

if (!existsSync(manifestPath)) {
  fail(`manifest missing: ${manifestPath}`);
} else {
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  if (manifest.schema_version !== "prism-h3-release-pointers-v1") {
    fail(`unexpected schema_version: ${manifest.schema_version}`);
  }

  const packageJson = JSON.parse(readFileSync(path.join(projectRoot, "package.json"), "utf8"));
  if (packageJson.version !== manifest.baseline.source_version) {
    fail(`package.json version ${packageJson.version} differs from baseline ${manifest.baseline.source_version}`);
  }

  const requiredLanes = new Set([
    "source_mainline",
    "frontend_candidate",
    "local_installed",
    "windows_directory_package",
    "unified_windows_delivery",
    "cloud_poc"
  ]);
  const laneIds = new Set(manifest.lanes.map((lane) => lane.id));
  for (const laneId of requiredLanes) {
    if (!laneIds.has(laneId)) fail(`required lane missing: ${laneId}`);
  }
  if (laneIds.size !== manifest.lanes.length) fail("duplicate lane id detected");

  const gitCheck = spawnSync("git", ["cat-file", "-e", `${manifest.baseline.commit}^{commit}`], {
    cwd: projectRoot,
    encoding: "utf8"
  });
  if (gitCheck.status !== 0) fail(`baseline commit is unavailable: ${manifest.baseline.commit}`);

  let artifactCount = 0;
  let hashCount = 0;
  for (const lane of manifest.lanes) {
    for (const artifact of lane.artifacts ?? []) {
      artifactCount += 1;
      let artifactPath;
      try {
        artifactPath = resolveArtifact(artifact);
      } catch (error) {
        fail(error.message);
        continue;
      }
      if (!existsSync(artifactPath)) {
        fail(`${artifact.label} is missing: ${artifactPath}`);
        continue;
      }
      const actualSize = statSync(artifactPath).size;
      if (actualSize !== artifact.size_bytes) {
        fail(`${artifact.label} size mismatch: expected ${artifact.size_bytes}, got ${actualSize}`);
        continue;
      }
      if (verifyHashes) {
        const actualHash = sha256(artifactPath);
        hashCount += 1;
        if (actualHash !== artifact.sha256) {
          fail(`${artifact.label} SHA-256 mismatch: expected ${artifact.sha256}, got ${actualHash}`);
        }
      }
    }
  }

  if (!process.exitCode) {
    console.log(`[release-pointers] OK: ${manifest.lanes.length} lanes, ${artifactCount} artifacts, source ${packageJson.version}`);
    console.log(`[release-pointers] baseline: ${manifest.baseline.commit}`);
    console.log(`[release-pointers] SHA-256 verified: ${verifyHashes ? hashCount : "skipped (use --hash)"}`);
  }
}
