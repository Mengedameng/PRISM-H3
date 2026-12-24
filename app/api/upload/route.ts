import { comfyFetch, jsonError } from "@/lib/comfy";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

function assetLibraryRoot() {
  const configured = process.env.PRISM_H3_ASSET_LIBRARY_PATH || "";
  if (!configured || !path.isAbsolute(configured)) return "";
  return path.resolve(configured);
}

async function persistAsset(file: File, extension: string, kind: string) {
  const root = assetLibraryRoot();
  if (!root) return null;
  fs.mkdirSync(root, { recursive: true });
  const filename = `${randomUUID()}.${extension}`;
  const target = path.join(root, filename);
  const temporary = `${target}.tmp`;
  try {
    await pipeline(
      Readable.fromWeb(file.stream() as never),
      fs.createWriteStream(temporary, { flags: "wx" }),
    );
    fs.renameSync(temporary, target);
    return {
      filename,
      subfolder: "",
      type: "asset" as const,
      kind,
      originalName: file.name,
      size: file.size,
    };
  } catch (error) {
    fs.rmSync(temporary, { force: true });
    fs.rmSync(target, { force: true });
    throw error;
  }
}

export async function POST(request: Request) {
  try {
    const incoming = await request.formData();
    const file = incoming.get("file");
    if (!(file instanceof File)) {
      return Response.json({ ok: false, error: "没有收到文件" }, { status: 400 });
    }
    const kind = String(incoming.get("kind") || "image");
    const limits: Record<string, number> = { image: 50 * 1024 * 1024, video: 250 * 1024 * 1024, audio: 100 * 1024 * 1024 };
    if (!(kind in limits)) return Response.json({ ok: false, error: "素材类型无效" }, { status: 400 });
    if (file.size > limits[kind]) {
      return Response.json(
        { ok: false, error: kind === "image" ? "单张图片不能超过50MB" : kind === "video" ? "单个视频不能超过250MB" : "单个音频不能超过100MB" },
        { status: 400 },
      );
    }

    const extension = file.name.split(".").pop()?.toLowerCase() || "";
    const allowedByKind: Record<string, string[]> = {
      image: ["png", "jpg", "jpeg", "webp"],
      video: ["mp4", "mov", "webm", "mkv"],
      audio: ["wav", "mp3", "m4a", "flac", "ogg"],
    };
    const allowedExtension = allowedByKind[kind].includes(extension);
    const header = new Uint8Array(await file.slice(0, 12).arrayBuffer());
    const isPng = header.length >= 8 &&
      [137, 80, 78, 71, 13, 10, 26, 10].every((value, index) => header[index] === value);
    const isJpeg = header.length >= 3 && header[0] === 255 && header[1] === 216 && header[2] === 255;
    const isWebp = header.length >= 12 &&
      String.fromCharCode(...header.slice(0, 4)) === "RIFF" &&
      String.fromCharCode(...header.slice(8, 12)) === "WEBP";
    const isIsoMedia = header.length >= 8 && String.fromCharCode(...header.slice(4, 8)) === "ftyp";
    const isEbml = header.length >= 4 && header[0] === 0x1a && header[1] === 0x45 && header[2] === 0xdf && header[3] === 0xa3;
    const isWav = header.length >= 12 && String.fromCharCode(...header.slice(0, 4)) === "RIFF" && String.fromCharCode(...header.slice(8, 12)) === "WAVE";
    const isMp3 = String.fromCharCode(...header.slice(0, 3)) === "ID3" || (header[0] === 0xff && (header[1] & 0xe0) === 0xe0);
    const isFlac = String.fromCharCode(...header.slice(0, 4)) === "fLaC";
    const isOgg = String.fromCharCode(...header.slice(0, 4)) === "OggS";
    const validHeader = kind === "image"
      ? isPng || isJpeg || isWebp
      : kind === "video"
        ? isIsoMedia || isEbml
        : isWav || isMp3 || isIsoMedia || isFlac || isOgg;
    if (!allowedExtension || !validHeader) {
      return Response.json(
        { ok: false, error: kind === "image" ? "仅支持真实的 PNG、JPG/JPEG、WEBP 图片；不支持 ICO" : kind === "video" ? "仅支持真实的 MP4、MOV、WEBM、MKV 视频" : "仅支持真实的 WAV、MP3、M4A、FLAC、OGG 音频" },
        { status: 400 },
      );
    }

    const stem = file.name
      .replace(/\.[^.]+$/, "")
      .replace(/[^a-zA-Z0-9_-]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 40) || "image";
    const storedName = `${Date.now()}_${crypto.randomUUID()}_${stem}.${extension}`;
    const asset = await persistAsset(file, extension, kind);
    const payload = new FormData();
    payload.append("image", file, storedName);
    payload.append("type", "input");
    payload.append("subfolder", "h3-local-console");
    payload.append("overwrite", "true");
    let response: Response;
    try {
      response = await comfyFetch("/upload/image", {
        method: "POST",
        body: payload,
      });
    } catch (error) {
      if (asset) fs.rmSync(path.join(assetLibraryRoot(), asset.filename), { force: true });
      throw error;
    }
    const result = await response.json();
    if (!response.ok) {
      if (asset) fs.rmSync(path.join(assetLibraryRoot(), asset.filename), { force: true });
      return Response.json({ ok: false, error: result?.error || "素材上传到后端失败" }, { status: response.status });
    }
    const stored = result.subfolder
      ? `${result.subfolder}/${result.name}`
      : result.name;
    return Response.json({ ok: true, stored, asset, ...result });
  } catch (error) {
    return jsonError(error);
  }
}
