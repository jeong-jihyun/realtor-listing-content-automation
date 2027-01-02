import { order, stamp, type Draft, type Type } from "./draft.ts";
import type { Data } from "./listing.ts";
import type { Office } from "./office.ts";
// 중개사 승인. 승인은 그때 본 글, 매물 정보, 사진에만 통합니다. 하나라도 바뀌면 key가 달라져 저절로 풀립니다.
export const DAYS = 7, TRIES = 5;
export type Status = "wait" | "ok" | "fix" | "off";
export type Approval = { id: string; listing_id: string; type: Type; token: string; code: string; status: Status; key: string; tries: number; until: number; by: string; note: string; seen: number; answered_at: number; created_at: number };
export type State = "none" | "wait" | "late" | "lock" | "stale" | "ok" | "fix";
export const key = (x: Draft, d: Data, o: Office | undefined, pics: { id: string; v: number }[]) => JSON.stringify([x.ver, stamp(d, o), order(x.data).map((i) => [i, pics.find((p) => p.id === i)?.v ?? 0])]);
export function stateOf(a: Approval | undefined, k: string, now = Date.now()): State {
  if (!a || a.status === "off") return "none";
  if (a.status === "fix") return "fix";
  if (a.key !== k) return "stale";
  return a.status === "ok" ? "ok" : a.until <= now ? "late" : a.tries >= TRIES ? "lock" : "wait";
}
export const LABEL: Record<State, string> = { none: "승인 전", wait: "승인 기다리는 중", late: "링크 기한 지남", lock: "번호를 여러 번 틀림", stale: "바뀌어서 다시 승인 필요", ok: "승인 완료", fix: "수정 요청" };
export type Log = { id: string; at: number; act: string; who: string; note: string; text: string };
/** 중개사에게 보여 주는 내용. 운영자만 보는 정보는 담지 않습니다 */
export type Doc = { type: Type; name: string; office: string; sub: string; data: Draft["data"]; lines: [string, string][]; pics: string[]; status: Status; by: string; note: string; until: number };
