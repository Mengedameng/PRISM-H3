import { comfyFetch, jsonError } from "@/lib/comfy";
import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";

function pathIsInside(candidate: string, root: string) {
  const relative = path.relative(path.resolve(root), path.resolve(candidate));
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

function contentTypeFor(filename: string) {
  const extension = path.extname(filename).toLowerCase();
  const types: Record<string, string> = {
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".mp4": "video/mp4",
    ".mov": "video/quicktime",
    ".webm": "video/webm",
    ".mkv": "video/x-matroska",
    ".wav": "audio/wav",
    ".mp3": "audio/mpeg",
    ".m4a": "audio/mp4",
    ".flac": "audio/flac",
    ".ogg": "audio/ogg",
  };
  return types[extension] || "application/octet-stream";
}

function managedAssetResponse(request: Request, filename: string) {
  const rootValue = process.env.PRISM_H3_ASSET_LIBRARY_PATH || "";
  if (!rootValue || !path.isAbsolute(rootValue)) {
    return Response.json({ ok: false, error: "本地素材库不可用" }, { status: 404 });
  }
  const root = path.resolve(rootValue);
  const candidate = path.join(root, filename);
  if (!pathIsInside(candidate, root) || !fs.existsSync(candidate)) {
    return Response.json({ ok: false, error: "历史参考素材不存在" }, { status: 404 });
  }
  const realRoot = fs.realpathSync(root);
  const realCandidate = fs.realpathSync(candidate);
  if (!pathIsInside(realCandidate, realRoot)) {
    return Response.json({ ok: false, error: "历史参考素材路径无效" }, { status: 403 });
  }
  const stat = fs.statSync(realCandidate);
  if (!stat.isFile()) return Response.json({ ok: false, error: "历史参考素材不是文件" }, { status: 400 });
  const range = request.headers.get("range");
  let start = 0;
  let end = stat.size - 1;
  let status = 200;
  if (range) {
    const match = range.match(/^bytes=(\d*)-(\d*)$/);
    if (!match) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${stat.size}` } });
    start = match[1] ? Number(match[1]) : 0;
    end = match[2] ? Math.min(Number(match[2]), stat.size - 1) : stat.size - 1;
    if (start > end || start >= stat.size) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${stat.size}` } });
    status = 206;
  }
  const headers = new Headers({
    "Accept-Ranges": "bytes",
    "Cache-Control": "private, max-age=300",
    "Content-Length": String(end - start + 1),
    "Content-Type": contentTypeFor(filename),
    "Last-Modified": stat.mtime.toUTCString(),
  });
  if (status === 206) headers.set("Content-Range", `bytes ${start}-${end}/${stat.size}`);
  const stream = fs.createReadStream(realCandidate, { start, end });
  return new Response(Readable.toWeb(stream) as unknown as BodyInit, { status, headers });
}

function allowedOutputRoots() {
  const roots: string[] = [];
  try {
    const settings = JSON.parse(fs.readFileSync(process.env.PRISM_H3_SETTINGS_PATH || "", "utf8"));
    if (typeof settings.outputDirectory === "string" && settings.outputDirectory) roots.push(settings.outputDirectory);
    if (Array.isArray(settings.knownOutputDirectories)) roots.push(...settings.knownOutputDirectories);
    const profiles = Array.isArray(settings.backendProfiles) ? settings.backendProfiles : [];
    for (const profile of profiles) {
      if (typeof profile?.launcher === "string" && profile.launcher) {
        roots.push(path.join(path.dirname(path.resolve(profile.launcher)), "ComfyUI", "output"));
      }
    }
  } catch {
    return [];
  }
  return [...new Set(roots.filter((root) => typeof root === "string" && path.isAbsolute(root)).map((root) => path.resolve(root)))];
}

function localVideoResponse(request: Request, rootValue: string, filename: string, subfolder: string) {
  const allowedRoot = allowedOutputRoots().find((root) => root.toLowerCase() === path.resolve(rootValue).toLowerCase());
  if (!allowedRoot) return Response.json({ ok: false, error: "输出目录不在客户端允许列表内" }, { status: 403 });
  const candidate = path.join(allowedRoot, subfolder.replaceAll("/", path.sep), filename);
  if (!pathIsInside(candidate, allowedRoot) || !fs.existsSync(candidate)) {
    return Response.json({ ok: false, error: "视频文件不存在" }, { status: 404 });
  }
  const realRoot = fs.realpathSync(allowedRoot);
  const realCandidate = fs.realpathSync(candidate);
  if (!pathIsInside(realCandidate, realRoot)) return Response.json({ ok: false, error: "视频路径无效" }, { status: 403 });
  const stat = fs.statSync(realCandidate);
  if (!stat.isFile()) return Response.json({ ok: false, error: "目标不是视频文件" }, { status: 400 });
  const range = request.headers.get("range");
  let start = 0;
  let end = stat.size - 1;
  let status = 200;
  if (range) {
    const match = range.match(/^bytes=(\d*)-(\d*)$/);
    if (!match) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${stat.size}` } });
    start = match[1] ? Number(match[1]) : 0;
    end = match[2] ? Math.min(Number(match[2]), stat.size - 1) : stat.size - 1;
    if (start > end || start >= stat.size) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${stat.size}` } });
    status = 206;
  }
  const headers = new Headers({
    "Accept-Ranges": "bytes",
    "Cache-Control": "private, max-age=60",
    "Content-Length": String(end - start + 1),
    "Content-Type": contentTypeFor(filename),
    "Last-Modified": stat.mtime.toUTCString(),
  });
  if (status === 206) headers.set("Content-Range", `bytes ${start}-${end}/${stat.size}`);
  const stream = fs.createReadStream(realCandidate, { start, end });
  return new Response(Readable.toWeb(stream) as unknown as BodyInit, { status, headers });
}

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const filename = url.searchParams.get("filename") || "";
    const subfolder = url.searchParams.get("subfolder") || "";
    const type = url.searchParams.get("type") || "output";
    const root = url.searchParams.get("root") || "";
    if (!filename || filename.includes("..") || subfolder.includes("..")) {
      return Response.json({ ok: false, error: "媒体路径无效" }, { status: 400 });
    }
    if (type === "asset") return managedAssetResponse(request, filename);
    if (root && type === "output") return localVideoResponse(request, root, filename, subfolder);
    const query = new URLSearchParams({ filename, subfolder, type });
    const headers: HeadersInit = {};
    const range = request.headers.get("range");
    if (range) headers.Range = range;
    const response = await comfyFetch(`/view?${query.toString()}`, { headers });
    const outgoing = new Headers();
    for (const name of [
      "content-type",
      "content-length",
      "content-range",
      "accept-ranges",
      "last-modified",
    ]) {
      const value = response.headers.get(name);
      if (value) outgoing.set(name, value);
    }
    outgoing.set("Cache-Control", "private, max-age=60");
    return new Response(response.body, {
      status: response.status,
      headers: outgoing,
    });
  } catch (error) {
    return jsonError(error);
  }
}
