const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const repo = 'E:/ChatGPT/minimax';
const evidence = 'D:/AI/PRISM-H3-Comfy035-20260915/evidence';
const out = fs.openSync(path.join(evidence, 'preview.log'), 'a');
const child = spawn(process.execPath, [path.join(repo, 'dist/standalone/server.js')], {
  cwd: path.join(repo, 'dist'), windowsHide: true,
  env: { ...process.env, PORT: '4173', HOSTNAME: '127.0.0.1', COMFY_URL: 'http://127.0.0.1:65534' },
  stdio: ['ignore', out, out],
});
async function main() {
  try {
    let ready = false;
    for (let i=0; i<40; i++) {
      try { ready = (await fetch('http://127.0.0.1:4173')).ok; } catch {}
      if (ready) break;
      await new Promise(r=>setTimeout(r,500));
    }
    if (!ready) throw new Error('Preview did not become ready');
    const screenshot = spawn(process.execPath, [path.join(repo, 'scripts/capture-manual-screenshots.cjs')], {
      cwd: repo, windowsHide: true, stdio: 'inherit',
      env: { ...process.env,
        NODE_PATH: process.env.NODE_PATH || path.join(require('node:os').homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules'),
        PRISM_H3_SCREENSHOT_URL: 'http://127.0.0.1:4173',
        PRISM_H3_SCREENSHOT_BROWSER: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
      },
    });
    const code = await new Promise(resolve=>screenshot.on('exit', resolve));
    if (code) throw new Error('Screenshot capture failed: '+code);
  } finally { child.kill(); fs.closeSync(out); }
}
main().catch(e=>{ console.error(e); process.exitCode=1; });
