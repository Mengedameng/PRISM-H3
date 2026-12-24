import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const require = createRequire(import.meta.url);
const { batchLauncherArgs } = require("../electron/windows-launch.cjs");

test("batchLauncherArgs launches a cmd file whose path contains spaces", { skip: process.platform !== "win32" }, () => {
  const fixtureDir = fs.mkdtempSync(path.join(os.tmpdir(), "prism-h3-batch-launch-"));
  const launcherPath = path.join(fixtureDir, "launcher with spaces.cmd");
  const markerPath = path.join(fixtureDir, "started.txt");
  fs.writeFileSync(launcherPath, `@echo off\r\n> "${markerPath}" echo started\r\n`, "utf8");

  try {
    const result = spawnSync(
      process.env.ComSpec || "C:\\Windows\\System32\\cmd.exe",
      batchLauncherArgs(launcherPath),
      { cwd: fixtureDir, windowsHide: true, encoding: "utf8" },
    );

    assert.equal(result.status, 0, result.stderr || result.stdout);
    assert.equal(fs.readFileSync(markerPath, "utf8").trim(), "started");
  } finally {
    fs.rmSync(fixtureDir, { recursive: true, force: true });
  }
});
