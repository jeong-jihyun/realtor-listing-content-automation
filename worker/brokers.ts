// 공공데이터포털 호출. 중개사무소(15107745)와 건축물대장(15134735)이 함께 씁니다. 인증키는 서버에서만 쓰고 화면이나 기록에 남기지 않습니다.
export type Why = "nokey" | "key" | "limit" | "down";
export class SourceError extends Error { why: Why; constructor(why: Why) { super(why); this.why = why; } }
export type Row = Record<string, string>;
export const OFFICES = "https://api.data.go.kr/openapi/tn_pubr_public_med_office_api", LEDGER = "https://apis.data.go.kr/1613000/BldRgstHubService";
export async function ask(raw: string | undefined, params: Record<string, string>, url = OFFICES): Promise<{ rows: Row[]; total: number }> {
  let key = raw?.trim(); if (!key) throw new SourceError("nokey");
  if (/%[0-9a-f]{2}/i.test(key)) key = decodeURIComponent(key); // Encoding 키를 넣어도 되게
  let res: Response, text: string;
  try {
    res = await fetch(`${url}?${new URLSearchParams({ serviceKey: key, pageNo: "1", numOfRows: "100", type: "json", _type: "json", ...params })}`, { signal: AbortSignal.timeout(15000) });
    text = await res.text();
  } catch { throw new SourceError("down"); } // 원래 오류에는 인증키가 든 주소가 있을 수 있어 넘기지 않습니다
  const code = /"resultCode"\s*:\s*"?(\d+)|<(?:resultCode|returnReasonCode)>(\d+)</.exec(text), c = code?.[1] ?? code?.[2] ?? "";
  if (c === "03") return { rows: [], total: 0 };
  if (c === "22" || res.status === 429) throw new SourceError("limit");
  if (["20", "21", "30", "31", "32", "33"].includes(c) || res.status === 401 || res.status === 403) throw new SourceError("key");
  try { const j = JSON.parse(text), b = (j.response ?? j).body, i = b.items; return { rows: Array.isArray(i) ? i : i?.item ? [i.item].flat() : [], total: Number(b.totalCount) || 0 }; }
  catch { throw new SourceError("down"); }
}
