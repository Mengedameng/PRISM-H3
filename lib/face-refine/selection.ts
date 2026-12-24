import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { FaceBatch } from './workflow';
const key = randomBytes(32);
export function issueFaceScan(video: string, backend: string, detector: string, cutDetection: boolean, faces: number[], frames: number[]) {
  const value = Buffer.from(JSON.stringify({ video, backend, detector, cutDetection, faces, frames, expires: Date.now() + 24 * 3600000 })).toString('base64url');
  return value + '.' + createHmac('sha256', key).update(value).digest('base64url');
}
export function verifyFaceScan(config: FaceBatch, backend: string, detector: string) {
  const manual = config.subjects.filter(s => s.selection === 'manual');
  const references: Record<string, number> = {};
  if (!manual.length) return references;
  try {
    const [value, signature] = String(config.scanToken || '').split('.');
    const expected = createHmac('sha256', key).update(value).digest();
    const actual = Buffer.from(signature, 'base64url');
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) throw new Error();
    const scan = JSON.parse(Buffer.from(value, 'base64url').toString());
    if (scan.video !== config.video || scan.backend !== backend || scan.detector !== detector || scan.cutDetection !== config.cutDetection || scan.expires < Date.now()) throw new Error();
    for (const s of manual) {
      if (s.picks?.length !== scan.faces.length || s.picks!.some((n, i) => n >= scan.faces[i] || n < -1)) throw new Error();
      const frame = scan.frames?.[s.picks!.findIndex(n => n >= 0)];
      if (!Number.isSafeInteger(frame) || frame < 0) throw new Error();
      references[s.id] = frame;
    }
    for (let i = 0; i < scan.faces.length; i++) {
      const selected = manual.map(s => s.picks![i]).filter(n => n >= 0);
      if (new Set(selected).size !== selected.length) throw new Error('重复');
    }
    return references;
  } catch (error) {
    if (error instanceof Error && error.message === '重复') throw new Error('同一镜头中的同一张脸不能分配给两个人物。');
    throw new Error('选脸记录已失效或不完整，请重新扫描并逐镜头确认。');
  }
}
