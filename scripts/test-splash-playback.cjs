/* eslint-disable @typescript-eslint/no-require-imports */
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { app, BrowserWindow } = require("electron");

const projectRoot = path.resolve(__dirname, "..");
const splashHtml = path.join(projectRoot, "electron", "splash.html");
const splashVideo = process.argv[2]
  ? path.resolve(process.argv[2])
  : path.join(projectRoot, "electron", "assets", "PRISM-H3-splash.webm");
const splashPoster = path.join(projectRoot, "electron", "assets", "PRISM-H3-icon.png");

let exitCode = 1;

app.whenReady().then(async () => {
  const window = new BrowserWindow({
    width: 960,
    height: 540,
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  try {
    await window.loadFile(splashHtml, {
      query: {
        video: pathToFileURL(splashVideo).href,
        poster: pathToFileURL(splashPoster).href,
        message: "playback test",
      },
    });

    const result = await window.webContents.executeJavaScript(`
      new Promise((resolve) => {
        const video = document.querySelector("video");
        const inspect = () => resolve({
          currentTime: video.currentTime,
          duration: video.duration,
          paused: video.paused,
          ended: video.ended,
          readyState: video.readyState,
          networkState: video.networkState,
          error: video.error ? { code: video.error.code, message: video.error.message } : null,
          hidden: video.hidden,
        });
        setTimeout(inspect, 1200);
      })
    `);

    const playable = !result.error && !result.hidden && result.readyState >= 2 && result.currentTime > 0.2;
    console.log(JSON.stringify({ playable, video: splashVideo, ...result }, null, 2));
    exitCode = playable ? 0 : 1;
  } catch (error) {
    console.error(error.stack || error.message);
  } finally {
    window.destroy();
    app.quit();
  }
});

app.on("window-all-closed", () => {
  process.exit(exitCode);
});
