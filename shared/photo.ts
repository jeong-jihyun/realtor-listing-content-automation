// 사진과 가린 자리. 원본(o)은 로그인한 사람만 보고, 광고에는 가린 사진(m)만 씁니다.
export type Mask = [x: number, y: number, w: number, h: number]; // 사진 크기를 1로 본 위치
export type Photo = { id: string; listing_id: string; w: number; h: number; masks: Mask[]; checked: boolean; v: number; size: number };
/** Cloudflare 무료 저장 한도(계정 전체) */
export const ROOM = 5 * 1024 ** 3;
export const MAX = 20, MIN = 5, SIDE = 2000, LIMIT = 6 * 1024 * 1024, MASKS = 60;
const r4 = (n: number) => Math.round(n * 10000) / 10000;
/** 사진 밖으로 나간 자리를 잘라 내고, 너무 작은 것은 버립니다 */
export function cleanMasks(x: unknown): Mask[] {
  if (!Array.isArray(x)) return [];
  const out: Mask[] = [];
  for (const m of x.slice(0, MASKS)) {
    if (!Array.isArray(m) || m.length !== 4 || !m.every((n) => typeof n === "number" && Number.isFinite(n))) continue;
    const a = Math.min(1, Math.max(0, m[0])), b = Math.min(1, Math.max(0, m[1])), c = Math.min(1, Math.max(0, m[0] + m[2])), d = Math.min(1, Math.max(0, m[1] + m[3]));
    if (c - a >= 0.005 && d - b >= 0.005) out.push([r4(a), r4(b), r4(c - a), r4(d - b)]);
  }
  return out;
}
/** 얼굴 테두리를 머리까지 덮도록 넓힙니다 */
export const grow = ([x, y, w, h]: Mask): Mask => [x - w * 0.18, y - h * 0.25, w * 1.36, h * 1.4];
export const src = (p: Photo, kind: "m" | "o" = "m") => `/api/photos/${p.id}/${kind}?v=${p.v}`;
const size = (n: unknown) => (Number.isInteger(n) && (n as number) >= 1 && (n as number) <= 4000 ? (n as number) : 0);
export function cleanMeta(x: any): { w: number; h: number; n: number; masks: Mask[]; checked: boolean } | null {
  const w = size(x?.w), h = size(x?.h), n = Number.isInteger(x?.n) && x.n >= 0 ? x.n : -1;
  return w && h && n >= 0 ? { w, h, n, masks: cleanMasks(x.masks), checked: x.checked === true } : null;
}
export const isJpeg = (b: ArrayBuffer) => { const u = new Uint8Array(b, 0, Math.min(3, b.byteLength)); return b.byteLength > 100 && u[0] === 0xff && u[1] === 0xd8 && u[2] === 0xff; };
/** JPEG 안에 찍은 곳·기기 정보(EXIF·XMP)가 남아 있는지 봅니다 */
export function hasExif(b: ArrayBuffer): boolean {
  const u = new Uint8Array(b); let i = 2;
  while (i + 4 < u.length && u[i] === 0xff) { const t = u[i + 1]; if (t === 0xda || t === 0xd9) return false; if (t === 0xe1) return true; i += 2 + ((u[i + 2] << 8) | u[i + 3]); }
  return false;
}
/** 그림은 그대로 두고 EXIF·XMP 같은 부가 정보 칸만 뺍니다. 아이폰은 다시 그린 사진에도 이 칸을 넣습니다 */
export function strip(b: ArrayBuffer): ArrayBuffer {
  const u = new Uint8Array(b), keep: Uint8Array[] = [u.subarray(0, 2)]; let i = 2;
  while (i + 4 < u.length && u[i] === 0xff && u[i + 1] !== 0xda) { const t = u[i + 1], n = 2 + ((u[i + 2] << 8) | u[i + 3]); if (!(t === 0xe1 || (t >= 0xe3 && t <= 0xed) || t === 0xef || t === 0xfe)) keep.push(u.subarray(i, i + n)); i += n; }
  keep.push(u.subarray(i)); const out = new Uint8Array(keep.reduce((n, k) => n + k.length, 0)); let at = 0; for (const k of keep) { out.set(k, at); at += k.length; } return out.buffer;
}
