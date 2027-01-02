import { type Office, fullAddr } from "./office.ts";
// 매물 정보와 표시사항 규칙. 근거: 공인중개사법 시행령 제17조의2,
// 국토교통부고시 제2024-748호(2025-01-01 시행) 전문과 2027-01-02에 대조함. 고시가 바뀌면 lacks()와 lines()를 고치세요.
// house는 지번을 가릴 수 있는 단독주택만. 다가구는 고시 제6조 1호 나목이라 공동주택처럼 지번과 층을 적습니다
export type Group = "home" | "house" | "shop" | "land";
export const KINDS = [
  { id: "apt", label: "아파트", use: "공동주택(아파트)", group: "home" },
  { id: "villa", label: "빌라·연립", use: "공동주택(연립·다세대)", group: "home" },
  { id: "offi", label: "오피스텔", use: "업무시설(오피스텔)", group: "home" },
  { id: "house", label: "단독주택", use: "단독주택", group: "house" },
  { id: "multi", label: "다가구·원룸", use: "단독주택(다가구주택)", group: "home" },
  { id: "shop", label: "상가", use: "근린생활시설", group: "shop" },
  { id: "office", label: "사무실", use: "업무시설(사무소)", group: "shop" },
  { id: "land", label: "토지", use: "토지", group: "land" },
] as const;
export const DEALS = [["sale", "매매"], ["jeonse", "전세"], ["month", "월세"]] as const;
export const FEES = [["1", "일반(공용)관리비"], ["2", "전기료"], ["3", "수도료"], ["4", "가스사용료"], ["5", "난방비"], ["6", "인터넷 사용료"], ["7", "TV 사용료"], ["8", "기타관리비"]] as const;
export const DIRS = ["동", "서", "남", "북", "북동", "남동", "남서", "북서"] as const;
export const JIMOK = ["대", "전", "답", "과수원", "임야", "목장용지", "공장용지", "창고용지", "잡종지", "도로", "주차장", "주유소용지", "학교용지", "종교용지", "광천지", "염전", "철도용지", "제방", "하천", "구거", "유지", "양어장", "수도용지", "공원", "체육용지", "유원지", "사적지", "묘지"];
export const SRCS = ["의뢰인에게 확인", "현장에서 확인", "건축물대장·등기 확인", "토지대장·등기 확인"];
const PICK: Record<string, readonly string[]> = {
  kind: KINDS.map((k) => k.id), deal: DEALS.map((d) => d[0]), hideFloor: ["1"], hideLot: ["1"], band: ["저", "중", "고"], move: ["now", "day", "part"], part: ["초순", "중순", "하순"],
  parkBy: ["all", "home"], fee: ["none", "flat", "avg"], feeUnknown: ["1"], dir: DIRS, ledger: ["ok", "bad", "no"], jimok: JIMOK, src: SRCS,
};
const TEXT: Record<string, number> = { office: 40, name: 40, jibun: 80, road: 80, dong: 10, ho: 10, dirBase: 10, point: 300, memo: 300 };
const INT: Record<string, number> = { total: 3, price: 8, rent: 6, rooms: 2, baths: 2, parkReal: 5 };
const DEC: Record<string, number> = { area: 10, park: 7, feeWon: 7, a1: 7, a2: 7, a3: 7, a4: 7, a5: 7, a6: 7, a7: 7, a8: 7 };
const DATE = ["moveDate", "approved", "checked"];
export type Data = Record<string, string>;
export type Listing = { id: string; data: Data; updated_at: number; done?: number };
const real = (s: string) => { const d = new Date(`${s}T00:00:00Z`); return !Number.isNaN(+d) && d.toISOString().slice(0, 10) === s; };
/** 숫자 칸에 적는 동안 쓰는 정리. 소수점은 하나만 남깁니다 */
export const num = (v: string, dec: boolean, max: number) => { const s = v.replace(dec ? /[^\d.]/g : /\D/g, ""), [a, ...b] = s.split("."); return (b.length ? `${a}.${b.join("").slice(0, 2)}` : a).slice(0, max); };
/** 브라우저가 보낸 값을 믿지 않고 아는 칸만 모양을 맞춰 남깁니다 */
export function clean(x: unknown): Data {
  const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>, out: Data = {}, s = (k: string) => (typeof o[k] === "string" ? (o[k] as string).trim() : "");
  for (const k in PICK) if (PICK[k].includes(s(k))) out[k] = s(k);
  for (const k in TEXT) { const t = s(k).replace(k === "point" || k === "memo" ? /[\u0000-\u0009\u000b-\u001f\u007f]/g : /[\u0000-\u001f\u007f]/g, " ").slice(0, TEXT[k]).trim(); if (t) out[k] = t; }
  for (const [list, dec] of [[INT, false], [DEC, true]] as const) for (const k in list) { const t = num(s(k), dec, list[k]); if (t && t !== ".") out[k] = String(Number(t)); }
  for (const k of DATE) if (/^\d{4}-\d{2}-\d{2}$/.test(s(k)) && real(s(k))) out[k] = s(k);
  if (/^\d{4}-(0[1-9]|1[0-2])$/.test(s("month"))) out.month = s("month");
  if (/^\d{5}$/.test(s("zip"))) out.zip = s("zip");
  if (/^\d{10}$/.test(s("bcode"))) out.bcode = s("bcode"); // 법정동코드. 건축물대장을 찾을 때 씁니다
  const f = s("floor").toUpperCase().replace(/\s|층/g, "").replace(/^지하|^-/, "B"); if (/^B?[1-9]\d{0,2}$/.test(f)) out.floor = f;
  const inc = s("inc").split(",").filter((i) => FEES.some((y) => y[0] === i)); if (inc.length) out.inc = [...new Set(inc)].sort().join(",");
  return out;
}
export const kindOf = (d: Data) => KINDS.find((k) => k.id === d.kind);
export const dealOf = (d: Data) => DEALS.find((x) => x[0] === d.deal)?.[1] ?? "";
/** 지번 앞까지만 남긴 읍·면·동·리 주소 */
export const area = (jibun = "") => { const t = jibun.split(" "), i = t.findIndex((x) => /^(산?\d|산$)/.test(x)); return (i < 0 ? t : t.slice(0, i)).join(" "); };
const lot = (jibun = "") => area(jibun) !== jibun;
/** 만 원 단위 숫자를 읽기 쉽게: 35000 → 3억 5,000만 원 */
export function won(v = ""): string {
  const n = Number(v); if (!n) return "";
  const e = Math.floor(n / 10000), m = Math.round((n % 10000) * 100) / 100;
  return `${[e && `${e.toLocaleString("ko-KR")}억`, m && `${m.toLocaleString("ko-KR")}만`].filter(Boolean).join(" ")} 원`;
}
export const priceText = (d: Data) => (!d.price ? "" : d.deal === "month" ? `보증금 ${won(d.price)} / 월세 ${won(d.rent) || "미정"}` : won(d.price));
const floorText = (f = "") => (f ? (f[0] === "B" ? `지하 ${f.slice(1)}층` : `${f}층`) : "");
const itemized = (d: Data) => d.fee === "flat" && Number(d.feeWon) >= 10;
export const needItems = (d: Data) => itemized(d) && !d.feeUnknown;
export const titleOf = (d: Data) => d.name || area(d.jibun).split(" ").slice(-1)[0] || "주소를 아직 안 적은 매물";

export type Lack = { k: string; label: string };
/** 저장을 막는 잘못. 빈 칸은 막지 않습니다 */
export function wrong(d: Data): Record<string, string> {
  const e: Record<string, string> = {};
  if (!d.kind) e.kind = "매물 종류를 골라 주세요";
  if (!d.deal) e.deal = "거래 형태를 골라 주세요";
  if (d.floor && d.floor[0] !== "B" && d.total && Number(d.floor) > Number(d.total)) e.floor = "해당 층이 총 층수보다 높아요";
  return e;
}
/** 다가구는 집마다 따로 팔 수 없어, 매매면 건물 전체라 해당 층이 없습니다 */
export const whole = (d: Data) => d.kind === "multi" && d.deal === "sale";
/** 광고를 만들기 전에 채워야 하는 항목 */
export function lacks(d: Data): Lack[] {
  const g = kindOf(d)?.group, out: Lack[] = [], need = (ok: unknown, k: string, label: string) => { if (!ok) out.push({ k, label }); };
  need(d.office, "office", "중개사무소");
  need(d.jibun && ((g !== "home" && !(g === "house" && !d.hideLot)) || lot(d.jibun)), "jibun", d.jibun ? "지번까지 적은 주소" : "주소");
  if ((g === "home" && !whole(d)) || g === "shop") need(g === "home" && d.hideFloor ? d.band : d.floor, g === "home" && d.hideFloor ? "band" : "floor", g === "home" && d.hideFloor ? "저·중·고 층" : "해당 층");
  need(Number(d.price), "price", d.deal === "month" ? "보증금" : d.deal === "jeonse" ? "전세 보증금" : "매매가격");
  if (d.deal === "month") need(Number(d.rent), "rent", "월세");
  need(Number(d.area), "area", g === "land" ? "면적" : "전용면적");
  if (g === "land") need(d.jimok, "jimok", "지목");
  else {
    need(d.ledger, "ledger", "위반건축물 여부"); need(Number(d.total), "total", "총 층수"); need(d.approved, "approved", "사용승인일");
    if (g !== "shop") need(d.rooms, "rooms", "방 개수");
    need(d.baths, "baths", "욕실 개수");
    need(d.move === "now" || (d.move === "day" && d.moveDate) || (d.move === "part" && d.month && d.part), "move", "입주가능일");
    need(d.parkBy && d.park, "park", "주차대수");
    need(d.dir && d.dirBase, "dir", "방향과 기준");
    if (g !== "shop") need(d.fee, "fee", "관리비");
    if (d.fee && d.fee !== "none") {
      need(Number(d.feeWon), "feeWon", "관리비 금액");
      if (needItems(d)) {
        const inc = (d.inc ?? "").split(",").filter(Boolean), sum = inc.reduce((n, i) => n + Number(d[`a${i}`] ?? 0), 0);
        need(inc.length && inc.every((i) => d[`a${i}`]), "inc", "관리비 비목별 금액");
        if (inc.length && inc.every((i) => d[`a${i}`])) need(Math.abs(sum - Number(d.feeWon)) < 0.005, "inc", "관리비 비목 합계 (금액과 달라요)");
      }
    }
  }
  need(d.src && d.checked, "src", "확인한 방법과 날짜");
  return out;
}
const day = (s: string) => { const [y, m, d] = s.split("-").map(Number); return `${y}년 ${m}월${d ? ` ${d}일` : ""}`; };
/** 광고에 나갈 표시사항. 빈 항목은 값이 빈 줄로 나옵니다 */
export function lines(d: Data, o?: Office): [string, string][] {
  const k = kindOf(d), g = k?.group, fl = floorText(d.floor);
  const place = g === "home" ? [d.jibun, d.dong && `${d.dong.replace(/동$/, "")}동`, whole(d) ? "" : d.hideFloor ? d.band && `${d.band}층` : fl].filter(Boolean).join(" ") : g === "house" ? (d.hideLot ? area(d.jibun) : d.jibun ?? "") : g === "shop" ? [area(d.jibun), fl].filter(Boolean).join(" ") : area(d.jibun);
  const out: [string, string][] = [["소재지", place], [g === "land" ? "면적" : "전용면적", d.area ? `${d.area}㎡` : ""], ["가격", priceText(d)], ["매물 종류", g === "land" ? (d.jimok ? `토지(${d.jimok})` : "") : [k?.use, d.ledger === "bad" ? "위반건축물" : d.ledger === "no" ? "미등기건물" : ""].filter(Boolean).join(" · ")], ["거래 형태", dealOf(d)]];
  if (g !== "land") {
    const inc = (d.inc ?? "").split(",").filter(Boolean).map((i) => FEES.find((f) => f[0] === i)![1] + (needItems(d) && d[`a${i}`] ? ` ${won(d[`a${i}`])}` : ""));
    out.push(["총 층수", d.total ? `${d.total}층` : ""], ["입주가능일", d.move === "now" ? "즉시입주" : d.move === "day" && d.moveDate ? day(d.moveDate) : d.move === "part" && d.month && d.part ? `${day(d.month)} ${d.part}` : ""]);
    if (g !== "shop" || d.rooms) out.push(["방 개수", d.rooms ? `${d.rooms}개` : ""]);
    out.push(["욕실 개수", d.baths ? `${d.baths}개` : ""], ["사용승인일", d.approved ? day(d.approved) : ""], ["주차대수", d.parkBy && d.park ? `${d.parkBy === "home" ? "세대당" : "총"} ${d.park}대${d.parkReal ? ` (실제 사용 가능 ${d.parkReal}대)` : ""}` : ""]);
    if (g !== "shop" || d.fee) out.push(["관리비", d.fee === "none" ? "없음" : d.feeWon ? `월 ${won(d.feeWon)}${d.fee === "avg" ? " (월평균)" : ""}${inc.length ? ` · ${inc.join(", ")}${needItems(d) ? "" : " 포함"}` : ""}${itemized(d) && d.feeUnknown ? " · 비목별 금액은 확인할 수 없음" : ""}` : ""]);
    out.push(["방향", d.dir ? `${d.dir}향${d.dirBase ? ` (${d.dirBase} 기준)` : ""}` : ""]);
  }
  out.push(["중개사무소", o ? o.name : ""]);
  if (o) out.push(["사무소 소재지", fullAddr(o)], ["연락처", o.tel], ["등록번호", o.reg], ["대표", o.rep]);
  return out;
}
