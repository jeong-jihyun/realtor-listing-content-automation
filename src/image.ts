import { SIDE, cleanMasks, grow, strip, type Mask, type Photo } from "../shared/photo.ts";
import { ApiError } from "./api";
// 사진은 이 기기 안에서 줄이고, 얼굴을 찾고, 가립니다. 얼굴 찾기에 사진을 밖으로 보내지 않습니다
type Face = typeof import("@vladmandic/face-api");
const canvas = (w: number, h: number) => { const c = document.createElement("canvas"); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
const pen = (c: HTMLCanvasElement) => c.getContext("2d", { willReadFrequently: true })!;
export async function picture(file: Blob, side = SIDE): Promise<HTMLCanvasElement> {
  let b: ImageBitmap; try { b = await createImageBitmap(file, { imageOrientation: "from-image" }); } catch { throw new Error("이 기기에서 열 수 없는 사진이에요. JPG나 PNG로 바꿔 주세요."); }
  const k = Math.min(1, side / Math.max(b.width, b.height)), c = canvas(b.width * k, b.height * k), x = pen(c); x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); x.imageSmoothingQuality = "high"; x.drawImage(b, 0, 0, c.width, c.height); b.close(); return c;
}
let loading: Promise<Face> | null = null;
const tool = () => (loading ??= (async () => { const f = await import("@vladmandic/face-api"), tf = f.tf as unknown as { setBackend(n: string): Promise<boolean>; ready(): Promise<void> }; if (!(await tf.setBackend("webgl").catch(() => false))) await tf.setBackend("cpu"); await tf.ready(); await f.nets.ssdMobilenetv1.loadFromUri("/model"); return f; })().catch((e) => { loading = null; throw e; }));
/** 얼굴 자리. 도구를 못 쓰는 기기면 null이라 사람이 모두 봐야 합니다 */
export async function faces(c: HTMLCanvasElement): Promise<Mask[] | null> {
  try { const f = await tool(), d = await f.detectAllFaces(c as never, new f.SsdMobilenetv1Options({ minConfidence: 0.3, maxResults: 40 })); return cleanMasks(d.map(({ box: b }) => grow([b.x / c.width, b.y / c.height, b.width / c.width, b.height / c.height]))); }
  catch { return null; }
}
/** 가린 자리를 둘레 색으로 메웁니다. 안쪽 그림은 전혀 쓰지 않아 되살릴 수 없습니다 */
export function paint(from: HTMLCanvasElement, masks: Mask[], side: number): HTMLCanvasElement {
  const k = Math.min(1, side / Math.max(from.width, from.height)), out = canvas(from.width * k, from.height * k), x = pen(out), s = pen(from), W = out.width, H = out.height; x.imageSmoothingQuality = "high"; x.drawImage(from, 0, 0, W, H);
  for (const [a, b, w, h] of masks) {
    const X = a * from.width, Y = b * from.height, X2 = X + w * from.width, Y2 = Y + h * from.height, r = Math.max(4, Math.round(Math.min(X2 - X, Y2 - Y) * 0.15)), t = canvas(2, 2), q = pen(t), px = q.createImageData(2, 2);
    [[X - r, Y - r], [X2, Y - r], [X - r, Y2], [X2, Y2]].forEach(([u, v], i) => { const d = s.getImageData(Math.round(Math.min(from.width - r, Math.max(0, u))), Math.round(Math.min(from.height - r, Math.max(0, v))), r, r).data; let R = 0, G = 0, B = 0; for (let j = 0; j < d.length; j += 4) { R += d[j]; G += d[j + 1]; B += d[j + 2]; } const n = d.length / 4; px.data.set([R / n, G / n, B / n, 255], i * 4); });
    q.putImageData(px, 0, 0); x.imageSmoothingEnabled = true; x.drawImage(t, 0, 0, 2, 2, Math.floor(a * W), Math.floor(b * H), Math.ceil(w * W) + 1, Math.ceil(h * H) + 1);
  }
  return out;
}
const jpeg = async (c: HTMLCanvasElement, q: number) => { const b = await new Promise<Blob | null>((ok) => c.toBlob(ok, "image/jpeg", q)); if (!b) throw new Error("사진을 저장할 모양으로 바꾸지 못했어요."); return strip(await b.arrayBuffer()); };
async function send(path: string, method: string, meta: object, parts: ArrayBuffer[]): Promise<Photo> {
  let r: Response; try { r = await fetch(`/api${path}`, { method, headers: { "x-photo": JSON.stringify(meta) }, body: new Blob(parts) }); } catch { throw new ApiError(0, null, "인터넷 연결을 확인해 주세요."); }
  const j = (await r.json().catch(() => null)) as { error?: string } | null; if (!r.ok) throw new ApiError(r.status, null, r.status === 401 ? "로그인이 풀렸어요. 새로고침한 뒤 다시 로그인해 주세요." : j?.error ?? "사진을 올리지 못했어요. 조금 뒤 다시 해 주세요."); return j as unknown as Photo;
}
const AD = 1600; // 광고에 쓸 가린 사진의 긴 쪽
export async function upload(listing: string, file: Blob): Promise<{ photo: Photo; looked: boolean }> {
  const c = await picture(file), found = await faces(c), masks = found ?? [], o = await jpeg(c, 0.86), m = await jpeg(paint(c, masks, AD), 0.84);
  return { photo: await send(`/listings/${listing}/photos`, "POST", { w: c.width, h: c.height, n: o.byteLength, masks }, [o, m]), looked: !!found };
}
export const save = async (p: Photo, c: HTMLCanvasElement, masks: Mask[]) => send(`/photos/${p.id}`, "PUT", { w: c.width, h: c.height, n: 0, masks, checked: true }, [await jpeg(paint(c, masks, AD), 0.84)]);
