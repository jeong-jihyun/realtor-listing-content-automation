import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { PAGE, REGIONS, areaName, match, type Broker } from "../shared/broker.ts";
import { regKey, type Office } from "../shared/office.ts";
import { api } from "./api";
type Got = { total: number; rows: Broker[] };
const ALL = "전국", LAST = "mh_area", SHOW = 50;
const kept = new Map<string, Broker[]>(); // 한 번 받은 지역은 앱을 닫기 전까지 다시 받지 않습니다
const last = () => { try { const [a, b] = (localStorage.getItem(LAST) ?? "").split("|"); return REGIONS[a]?.includes(b) ? [a, b] : ["", ""]; } catch { return ["", ""]; } };
export function BrokerSearch({ have, onPick, onClose }: { have: Office[]; onPick: (b: Broker) => void; onClose: () => void }) {
  const dlg = useRef<HTMLDialogElement>(null), run = useRef(0), [[sido, gu], setWhere] = useState(last), [q, setQ] = useState(""), [list, setList] = useState<Broker[] | null>(null), [busy, setBusy] = useState(""), [fail, setFail] = useState("");
  const all = sido === ALL, area = all ? "" : areaName(sido, gu), mine = useMemo(() => new Set(have.map((o) => regKey(o.reg))), [have]);
  useEffect(() => { dlg.current?.showModal(); document.body.style.overflow = "hidden"; return () => { document.body.style.overflow = ""; run.current = -1; }; }, []);
  async function load() {
    const id = ++run.current, on = () => run.current === id;
    setFail(""); setList(null); setBusy("");
    if (!area) return;
    try { localStorage.setItem(LAST, `${sido}|${gu}`); } catch { /* 못 쓰면 다음에 다시 고릅니다 */ }
    if (kept.has(area)) return setList(kept.get(area)!);
    setBusy(`${area} 사무소를 불러오는 중이에요.`);
    try {
      const get = (p: number) => api<Got>(`/brokers?area=${encodeURIComponent(area)}&p=${p}`), one = await get(1), rows = [...one.rows];
      if (on()) setList([...rows]);
      for (let p = 2; p <= Math.ceil(one.total / PAGE); p++) { if (!on()) return; setBusy(`${one.total.toLocaleString("ko-KR")}곳 가운데 ${rows.length.toLocaleString("ko-KR")}곳을 불러왔어요.`); rows.push(...(await get(p)).rows); if (on()) setList([...rows]); }
      kept.set(area, rows); if (on()) setBusy("");
    } catch (e) { if (on()) { setFail((e as Error).message); setBusy(""); } }
  }
  useEffect(() => { load(); }, [area]);
  async function whole(e: FormEvent) {
    e.preventDefault(); (document.activeElement as HTMLElement | null)?.blur(); if (!all) return;
    if (q.trim().length < 2) return setFail("이름을 두 글자 이상 적어 주세요.");
    const id = ++run.current; setFail(""); setList(null); setBusy("전국에서 찾는 중이에요.");
    try { const r = await api<Got>(`/brokers?q=${encodeURIComponent(q.trim())}`); if (run.current === id) { setList(r.rows); setBusy(""); } } catch (x) { if (run.current === id) { setFail((x as Error).message); setBusy(""); } }
  }
  const hits = useMemo(() => (list ? (all ? list : match(list, q)) : []), [list, q, all]);
  return <dialog ref={dlg} className="find bk" aria-labelledby="bk-t" onCancel={(e) => { e.preventDefault(); onClose(); }} onClick={(e) => e.target === dlg.current && onClose()}><div className="in">
    <div className="hd"><h2 id="bk-t">사무소 찾기</h2><button type="button" className="btn s t" onClick={onClose}>닫기</button></div>
    <div className="two"><div className="f"><label htmlFor="bk-a">시·도</label><select id="bk-a" value={sido} onChange={(e) => setWhere([e.target.value, ""])}><option value="">골라 주세요</option>{Object.keys(REGIONS).map((x) => <option key={x}>{x}</option>)}<option value={ALL}>전국 (목록에 없을 때)</option></select></div>
      <div className="f"><label htmlFor="bk-b">시·군·구</label><select id="bk-b" value={gu} disabled={!sido || all} onChange={(e) => setWhere([sido, e.target.value])}><option value="">{all ? "고르지 않아도 돼요" : "골라 주세요"}</option>{(REGIONS[sido] ?? []).map((x) => <option key={x}>{x}</option>)}</select></div></div>
    <form className={all ? "zip" : ""} onSubmit={whole}><div className="f"><input aria-label="사무소 이름" placeholder={all ? "이름 전체 또는 등록번호" : "이름 일부, 대표, 길 이름"} maxLength={40} value={q} disabled={!sido || (!all && !gu)} onChange={(e) => setQ(e.target.value)} enterKeyHint="search" /></div>{all && <button className="btn t">찾기</button>}</form>
    <div className="rows" aria-live="polite">
      {!sido || (!all && !gu) ? <p className="m">먼저 사무소가 있는 지역을 골라 주세요. 시·군·구가 목록에 없으면 시·도에서 '전국'을 고르면 돼요.</p> : all && !list && !busy && !fail ? <p className="m">이름이 정확히 같아야 찾을 수 있어요. 예: 하늘공인중개사사무소</p> : null}
      {fail && <p className="er" role="alert" style={{ color: "var(--bad)" }}>{fail} {!all && <button type="button" style={{ color: "var(--act)", fontWeight: 600, minHeight: 44 }} onClick={load}>다시 불러오기</button>}</p>}
      {busy && <p className="m">{busy}</p>}
      {list && !busy && !hits.length && <p className="m">{all ? "같은 이름이 없어요. 간판이나 등록증에 적힌 이름 그대로 적어 보세요." : "찾는 사무소가 없어요. 이름을 짧게 줄여 보거나, 닫고 직접 적어 주세요."}</p>}
      {hits.slice(0, SHOW).map((b, i) => { const dup = mine.has(regKey(b.reg)); return <button type="button" className="row" key={`${b.reg}${i}`} disabled={dup} onClick={() => onPick(b)}><span><b>{b.name}</b>{dup ? <i>이미 등록함</i> : (!b.rep || !b.tel) && <i>{[!b.rep && "대표", !b.tel && "전화번호"].filter(Boolean).join("·")} 없음</i>}</span><span className="m">{[b.rep, b.reg].filter(Boolean).join(" · ")}</span><span className="m">{[b.addr, b.addr2].filter(Boolean).join(", ")}</span></button>; })}
      {hits.length > SHOW && <p className="m">{hits.length.toLocaleString("ko-KR")}곳 가운데 {SHOW}곳만 보여 드려요. 이름을 더 적어 좁혀 보세요.</p>}
    </div></div></dialog>;
}
