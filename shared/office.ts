import { tel } from "./tel.ts";
// 중개사무소 정보. 모든 매물 광고에 함께 붙는 항목이라 하나라도 비면 저장하지 않습니다.
export type Office = { id: string; name: string; rep: string; reg: string; tel: string; zip: string; addr: string; addr2: string; memo: string };
export type OfficeInput = Omit<Office, "id">;
export const FIELDS: { k: keyof OfficeInput; label: string; hint: string; max: number; mode?: "tel" }[] = [
  { k: "name", label: "사무소 이름", hint: "예: 망원하늘 공인중개사사무소", max: 40 },
  { k: "rep", label: "대표 공인중개사", hint: "예: 김하늘", max: 20 },
  { k: "reg", label: "등록번호", hint: "예: 11440-2024-00001", max: 30 },
  { k: "tel", label: "전화번호", hint: "예: 02-555-0142", max: 20, mode: "tel" },
  { k: "addr", label: "사무소 주소", hint: "주소 검색을 눌러 찾으세요", max: 80 },
];
export const MEMO_MAX = 200, ADDR2_MAX = 60;
const text = (v: unknown, n: number) => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, n) : "");
/** 브라우저가 보낸 값을 믿지 않고 모양을 다시 맞춥니다 */
export function clean(x: unknown): OfficeInput {
  const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
  const out = { memo: text(o.memo, MEMO_MAX) } as OfficeInput;
  for (const f of FIELDS) out[f.k] = text(o[f.k], f.max);
  out.tel = tel(out.tel);
  out.zip = /^\d{5}$/.test(text(o.zip, 5)) ? text(o.zip, 5) : "";
  out.addr2 = text(o.addr2, ADDR2_MAX);
  return out;
}
export type Errors = Partial<Record<keyof OfficeInput, string>>;
export function check(o: OfficeInput): Errors {
  const e: Errors = {};
  if (o.name.length < 2) e.name = "사무소 이름을 적어 주세요";
  if (o.rep.length < 2) e.rep = "대표 공인중개사 이름을 적어 주세요";
  if (!/^[\d가-힣][\d가-힣\- ]{4,}$/.test(o.reg) || !/\d/.test(o.reg)) e.reg = "등록증에 적힌 등록번호를 그대로 적어 주세요";
  if (!/^(0\d{1,3}-?\d{3,4}-?\d{4}|1\d{3}-?\d{4})$/.test(o.tel)) e.tel = "전화번호를 02-555-0142처럼 적어 주세요";
  if (o.addr.length < 5) e.addr = "사무소 주소를 적어 주세요";
  return e;
}
/** 광고와 목록에 보일 한 줄 주소 */
export const fullAddr = (o: Pick<Office, "zip" | "addr" | "addr2">) => `${o.zip ? `(${o.zip}) ` : ""}${[o.addr, o.addr2].filter(Boolean).join(", ")}`;
/** 띄어쓰기와 줄표만 다른 등록번호는 같은 번호로 봅니다 */
export const regKey = (s: string) => s.replace(/[\s-]/g, "");
