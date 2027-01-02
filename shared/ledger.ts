import type { Data } from "./listing.ts";
// 건축물대장(국토교통부 건축HUB, 공공데이터포털 15134735)에서 온 값을 매물 칸에 맞춥니다. 위반건축물 여부는 이 자료에 없습니다
type Row = Record<string, unknown>;
export type Building = { id: string; name: string; use: string; total: string; approved: string; park: string; shared: boolean };
export type Ledger = { list: Building[]; unit: { area: string; floor: string } | null; why: "" | "noho" | "single" | "many" | "none" };
const t = (r: Row, k: string) => String(r[k] ?? "").trim(), n = (r: Row, k: string) => Number(r[k]) || 0;
/** "제101동", "101동", "101 동"을 같은 것으로 봅니다 */
export const plain = (s = "") => s.replace(/\s/g, "").replace(/^제(?=[\dA-Za-z가-힣])/, "").replace(/(동|호)$/, "").toUpperCase();
/** 지번 주소 끝의 번지. 산이면 plat이 1입니다 */
export function lotOf(jibun = ""): { plat: string; bun: string; ji: string } | null {
  const m = /(?:^|\s)(산)?\s*(\d{1,4})(?:-(\d{1,4}))?(?:번지)?$/.exec(jibun.trim()); return m ? { plat: m[1] ? "1" : "0", bun: m[2].padStart(4, "0"), ji: (m[3] ?? "0").padStart(4, "0") } : null;
}
const main = (r: Row) => !t(r, "mainAtchGbCd") || t(r, "mainAtchGbCd") === "0";
const cars = (r: Row) => n(r, "totPkngCnt") || ["indrMechUtcnt", "oudrMechUtcnt", "indrAutoUtcnt", "oudrAutoUtcnt"].reduce((s, k) => s + n(r, k), 0);
const day = (s: string) => { const d = /^(\d{4})(\d{2})(\d{2})$/.exec(s), x = d && `${d[1]}-${d[2]}-${d[3]}`; return x && !Number.isNaN(+new Date(x)) ? x : ""; };
export function read(titles: Row[], recaps: Row[], units: Row[], dong = "", ho = ""): Ledger {
  const all = recaps.reduce((m, r) => Math.max(m, cars(r)), 0), rows = titles.filter(main), hit = dong ? rows.filter((r) => plain(t(r, "dongNm")) === plain(dong)) : [], use = hit.length ? hit : rows;
  const list = use.map((r): Building => ({ id: t(r, "mgmBldrgstPk"), name: label(r), use: t(r, "mainPurpsCdNm"), total: n(r, "grndFlrCnt") ? String(n(r, "grndFlrCnt")) : "", approved: day(t(r, "useAprDay")), park: String(all || cars(r) || ""), shared: all > 0 && rows.length > 1 })).sort((a, b) => a.name.localeCompare(b.name, "ko", { numeric: true }));
  if (!ho) return { list, unit: null, why: rows.some((r) => t(r, "regstrGbCd") === "2") ? "noho" : "single" };
  const mine = units.filter((r) => t(r, "exposPubuseGbCd") === "1" && main(r) && plain(t(r, "hoNm")) === plain(ho) && (!dong || !hit.length || plain(t(r, "dongNm")) === plain(dong) || !plain(t(r, "dongNm"))));
  // 동이 여럿인데 적은 동이 대장에 없으면 다른 집의 값을 줄 수 있어 돌려주지 않습니다. 한 동짜리면 동 이름이 달라도 됩니다
  if (!mine.length || (dong && !hit.length && rows.length > 1)) return { list, unit: null, why: rows.some((r) => t(r, "regstrGbCd") === "2") ? "none" : "single" };
  if (new Set(mine.map((r) => t(r, "mgmBldrgstPk"))).size > 1) return { list, unit: null, why: "many" };
  const area = Math.round(mine.reduce((s, r) => s + n(r, "area"), 0) * 10000) / 10000, fl = [...new Set(mine.map((r) => (n(r, "flrNo") ? (t(r, "flrGbCd") === "10" ? "B" : "") + n(r, "flrNo") : "")))];
  return { list, unit: { area: area ? String(area) : "", floor: fl.length === 1 ? fl[0] : "" }, why: "" };
}
/** 대장에는 건물명에 동이 이미 들어 있거나 동 칸에 건물명을 또 적은 경우가 많습니다 */
function label(r: Row) { const b = t(r, "bldNm"), d = t(r, "dongNm"), x = /^\d+$/.test(d) ? `${d}동` : d; return !b || !d || b.replace(/\s/g, "").includes(x.replace(/\s/g, "")) ? b || x || t(r, "mainPurpsCdNm") || "이름 없는 건물" : `${b} ${x}`; }
/** 매물에 채울 칸. 대장에 없거나 0으로 적힌 값은 건드리지 않습니다 */
export function toData(b: Building | undefined, u: Ledger["unit"]): Data {
  const o: Data = {}; if (b?.total) o.total = b.total; if (b?.approved) o.approved = b.approved; if (b?.park) { o.park = b.park; o.parkBy = "all"; } if (u?.area) o.area = u.area.replace(/(\.\d\d)\d+$/, "$1"); if (u?.floor) o.floor = u.floor; return o;
}
