import { useEffect, useState } from "react";
import { lotOf, toData, type Ledger } from "../shared/ledger.ts";
import type { Data } from "../shared/listing.ts";
import { api } from "./api";
import { toast } from "./ui";

const NAME: [string, string, string][] = [["total", "총 층수", "층"], ["approved", "사용승인일", ""], ["park", "주차대수", "대"], ["area", "전용면적", "㎡"], ["floor", "해당 층", "층"]];
const WHY: Record<Ledger["why"], string> = { "": "", noho: "호수를 적고 다시 불러오면 전용면적과 층도 찾아요.", single: "이 건물은 대장에 호별 면적이 없어요. 전용면적은 직접 적어 주세요.", many: "같은 호수가 여러 동에 있어요. 동을 적고 다시 불러와 주세요.", none: "대장에서 이 호수를 찾지 못했어요. 동과 호수를 확인해 주세요." };
export function LedgerBox({ v, put, floor }: { v: Data; put: (x: Data) => void; floor: boolean }) {
  const [got, setGot] = useState<Ledger | null>(null), [at, setAt] = useState(""), [busy, setBusy] = useState(false), [fail, setFail] = useState(""), where = [v.jibun, v.bcode, v.dong, v.ho].join("|");
  useEffect(() => { setGot(null); setFail(""); }, [where]); // 주소나 호수가 바뀌면 앞에서 찾은 값은 버립니다
  async function load() {
    setFail(""); setGot(null); if (!v.bcode || !lotOf(v.jibun)) return setFail("주소 검색을 눌러 주소를 다시 골라 주세요. 손으로 적은 주소로는 찾을 수 없어요.");
    setBusy(true);
    try { const r = await api<Ledger>(`/ledger?${new URLSearchParams({ bcode: v.bcode, jibun: v.jibun, dong: v.dong ?? "", ho: v.ho ?? "" })}`); setAt(r.list.length === 1 ? r.list[0].id : ""); if (r.list.length) setGot(r); else setFail("이 주소의 건축물대장을 찾지 못했어요. 직접 적어 주세요."); } catch (e) { setFail((e as Error).message); }
    setBusy(false);
  }
  const b = got?.list.find((x) => x.id === at), x = got ? toData(b, got.unit) : {}; if (!floor) delete x.floor;
  const show = NAME.filter(([k]) => x[k]);
  return <div className="col ldg"><button type="button" className="btn s" disabled={busy} onClick={load}>{busy ? "건축물대장을 찾는 중" : "건축물대장에서 불러오기"}</button>
    {fail && <p className="note bad" role="alert">{fail}</p>}
    {got && <div className="card sky col" role="status"><h3>건축물대장에서 찾았어요</h3>
      {got.list.length > 1 && <div className="f" role="group" aria-label="건물 고르기"><span className="lb">어느 건물인가요</span><div className="chips">{got.list.slice(0, 40).map((i) => <button type="button" key={i.id} className="chip" aria-pressed={at === i.id} onClick={() => setAt(i.id)}>{i.name}</button>)}</div>{got.list.length > 40 && <p className="m">건물이 {got.list.length}개예요. 동을 적고 다시 불러오면 바로 찾아요.</p>}</div>}
      {(b || got.unit) && <div className="of"><dl>{show.map(([k, t, u]) => <div key={k}><dt>{t}</dt><dd>{x[k]}{u}{v[k] && v[k] !== x[k] && <span className="m"> (지금 적은 값 {v[k]}{u})</span>}{k === "park" && b?.shared && <span className="m"> (단지 전체)</span>}</dd></div>)}</dl></div>}
      {b && !b.park && <p className="m">주차대수는 대장에 적혀 있지 않아요. 확인해서 직접 적어 주세요.</p>}
      {got.why && <p className="m">{WHY[got.why]}</p>}
      {show.length > 0 && <button type="button" className="btn" onClick={() => { put(x); setGot(null); toast(`${show.map(([, t]) => t).join(", ")}을(를) 채웠어요.`); }}>이 값으로 채우기</button>}
      <p className="m">위반건축물인지는 이 자료에 없어요. 정부24에서 건축물대장을 떼어 확인해 주세요.</p></div>}</div>;
}
