import type { Type } from "./draft.ts";
// 블로그나 영상 채널에 올린 글. 앱이 대신 지우거나 고칠 수 없어, 주소를 적어 두고 할 일을 알려 줍니다.
export type Post = { id: string; listing_id: string; type: Type; url: string; key: string; posted_at: number; down_at: number };
export type PostState = "live" | "edit" | "take" | "down";
/** key는 올릴 때 승인받은 글의 값. 지금 글과 다르면 올린 글도 고쳐야 합니다 */
export const postState = (p: Post, done: boolean, now: string | undefined): PostState => (p.down_at ? "down" : done ? "take" : now !== undefined && p.key !== now ? "edit" : "live");
export const POST: Record<PostState, string> = { live: "올려 둔 글", edit: "고쳐야 할 글", take: "내려야 할 글", down: "내린 글" };
/** 주소를 다듬습니다. 웹 주소가 아니면 null */
export function cleanUrl(x: unknown): string | null {
  const s = typeof x === "string" ? x.trim().match(/(?:https?:\/\/)?[^\s"'<>]+\.[^\s"'<>]+/i)?.[0] : ""; if (!s || s.length > 500) return null;
  try { const u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`); return /^https?:$/.test(u.protocol) && /^[\w.-]+\.[a-z]{2,}$/i.test(u.hostname) && !u.username && !u.password ? u.href : null; } catch { return null; }
}
const PLACES: [RegExp, string][] = [[/(^|\.)naver\.(com|me)$/, "네이버"], [/(^|\.)tistory\.com$/, "티스토리"], [/(^|\.)instagram\.com$/, "인스타그램"], [/(^|\.)(youtube\.com|youtu\.be)$/, "유튜브"], [/(^|\.)tiktok\.com$/, "틱톡"]];
export const placeOf = (url: string) => { const h = new URL(url).hostname; return PLACES.find(([r]) => r.test(h))?.[1] ?? h.replace(/^www\./, ""); };
