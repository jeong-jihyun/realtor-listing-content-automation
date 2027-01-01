import { useState, type ChangeEvent, type FormEvent } from "react";
import { flushSync } from "react-dom";
import { ADDR2_MAX, FIELDS, MEMO_MAX, check, clean, fullAddr, type Errors, type Office, type OfficeInput } from "../shared/office.ts";
import { ApiError, api } from "./api";
import { BrokerSearch } from "./brokers";
import { AddressSearch } from "./address";
import { caret, tel } from "../shared/tel.ts";
import { A, Top, go, toast } from "./ui";
export function Offices({ list, reload }: { list: Office[]; reload: () => Promise<void> }) {
  const [ask, setAsk] = useState(""), [busy, setBusy] = useState(false);
  async function remove(o: Office) {
    setBusy(true);
    try { await api(`/offices/${o.id}`, "DELETE"); await reload(); toast(`${o.name}을(를) 지웠어요.`); } catch (e) { toast((e as Error).message); }
    setAsk(""); setBusy(false);
  }
  return <>
    <div className="hd"><h2>중개사무소 {list.length}곳</h2><A to="/settings/offices/new">새로 등록</A></div>
    {list.length === 0 && <div className="card sky col"><h3>아직 등록한 사무소가 없어요</h3><p>사무소 이름·대표·등록번호·전화·주소는 매물 광고에 꼭 들어가야 해서 먼저 등록합니다.</p><A to="/settings/offices/new" className="btn">사무소 등록하기</A></div>}
    <div className="gr">{list.map((o) => <article className="card of" key={o.id}>
      <div><h3>{o.name}</h3><dl>{FIELDS.slice(1).map((f) => <div key={f.k}><dt>{f.k === "rep" ? "대표" : f.k === "addr" ? "주소" : f.label}</dt><dd>{f.k === "addr" ? fullAddr(o) : o[f.k]}</dd></div>)}{o.memo && <div><dt>메모</dt><dd>{o.memo}</dd></div>}</dl></div>
      {ask === o.id ? <div className="col" style={{ gap: 10 }}><p className="note bad">지우면 되돌릴 수 없어요. 지울까요?</p><div className="two"><button className="btn s t" onClick={() => setAsk("")}>그대로 두기</button><button className="btn bad t" disabled={busy} onClick={() => remove(o)}>지우기</button></div></div>
        : <div className="two"><A to={`/settings/offices/${o.id}`} className="btn s t">고치기</A><button className="btn s t" aria-label={`${o.name} 지우기`} onClick={() => setAsk(o.id)}>지우기</button></div>}
    </article>)}</div>
  </>;
}
export function OfficeForm({ office, list = [], reload }: { office?: Office; list?: Office[]; reload: () => Promise<void> }) {
  const [v, set] = useState<OfficeInput>(() => clean(office ?? {})), [err, setErr] = useState<Errors>({}), [fail, setFail] = useState(""), [busy, setBusy] = useState(false), [find, setFind] = useState(false), [load, setLoad] = useState(false), [from, setFrom] = useState("");
  const show = (e: Errors) => { setErr(e); const k = FIELDS.find((f) => e[f.k])?.k; if (k) document.getElementById(`o-${k}`)?.focus(); };
  const put = (x: Partial<OfficeInput>) => { set((o) => ({ ...o, ...x })); setErr((e) => { const n = { ...e }; for (const k in x) delete n[k as keyof OfficeInput]; return n; }); };
  function typed(k: keyof OfficeInput, e: ChangeEvent<HTMLInputElement>) {
    const el = e.target;
    if (k === "addr") return put({ addr: el.value, zip: "" }); // 손으로 고치면 우편번호가 안 맞을 수 있어 비웁니다
    if (k !== "tel") return put({ [k]: el.value });
    const next = tel(el.value), at = caret(el.value.slice(0, el.selectionStart ?? el.value.length), next);
    flushSync(() => put({ tel: next })); el.setSelectionRange(at, at);
  }
  async function save(e: FormEvent) {
    e.preventDefault(); setFail("");
    const o = clean(v), bad = check(o); if (Object.keys(bad).length) return show(bad);
    setBusy(true);
    try { await api(office ? `/offices/${office.id}` : "/offices", office ? "PUT" : "POST", o); await reload(); go("/settings"); toast(office ? "고친 내용을 저장했어요." : "사무소를 등록했어요."); }
    catch (x) { const a = x as ApiError; if (a.errors) show(a.errors as Errors); else setFail(a.status === 401 ? "로그인이 풀렸어요. 새로고침한 뒤 다시 로그인해 주세요." : a.message); setBusy(false); }
  }
  return <><Top title={office ? "사무소 고치기" : "사무소 등록"} sub="모든 매물 광고에 자동으로 붙는 정보예요" back="/settings" />
    {!office && <div className="card sky col pull"><div><h2>사무소 정보 불러오기</h2><p>지역과 이름으로 찾으면 등록번호와 주소까지 채워 드려요.</p></div><button type="button" className="btn" onClick={() => setLoad(true)}>사무소 찾기</button>{from && <p className="note" role="status">{from}</p>}</div>}
    <form className="card col" onSubmit={save} noValidate>
      {FIELDS.map((f) => <div className="f" key={f.k}><label htmlFor={`o-${f.k}`}>{f.label}</label>
        {f.k === "addr" && <div className="zip"><input id="o-zip" readOnly tabIndex={-1} value={v.zip} placeholder="우편번호" aria-label="우편번호" onClick={() => setFind(true)} /><button type="button" className="btn t" onClick={() => setFind(true)}>주소 검색</button></div>}
        <input id={`o-${f.k}`} type={f.mode ?? "text"} inputMode={f.mode} maxLength={f.max} placeholder={f.hint} value={v[f.k]} aria-invalid={!!err[f.k]} aria-describedby={err[f.k] ? `e-${f.k}` : undefined} onChange={(e) => typed(f.k, e)} />
        {err[f.k] && <p className="er" id={`e-${f.k}`}>{err[f.k]}</p>}
        {f.k === "addr" && <input id="o-addr2" maxLength={ADDR2_MAX} placeholder="상세 주소 (예: 1층 101호)" aria-label="상세 주소" value={v.addr2} onChange={(e) => put({ addr2: e.target.value })} />}</div>)}
      <div className="f"><label htmlFor="o-memo">메모 (광고에는 나오지 않아요)</label><textarea id="o-memo" rows={3} maxLength={MEMO_MAX} value={v.memo} onChange={(e) => put({ memo: e.target.value })} /></div>
      {fail && <p className="note bad" role="alert">{fail}</p>}
      <button className="btn" disabled={busy}>{busy ? "저장하는 중" : "저장하기"}</button>
    </form>{load && <BrokerSearch have={list} onClose={() => setLoad(false)} onPick={(b) => { const o = clean({ ...v, name: b.name, rep: b.rep, reg: b.reg, tel: b.tel, addr: b.addr, addr2: b.addr2, zip: "" }); set(o); setLoad(false); const bad = check(o); setErr({}); const no = FIELDS.filter((f) => bad[f.k]).map((f) => f.label); setFrom(`${b.date ? `${b.date} 기준 자료예요. ` : ""}${no.length ? `${no.join(", ")}은(는) 자료에 없거나 모양이 달라 직접 적어 주세요.` : "지금과 다른 곳이 없는지 확인하고 저장해 주세요."}`); setTimeout(() => document.getElementById(`o-${FIELDS.find((f) => bad[f.k])?.k ?? "name"}`)?.focus(), 0); }} />}{find && <AddressSearch onClose={() => setFind(false)} onPick={({ zip, addr }) => { put({ zip, addr }); setFind(false); setTimeout(() => document.getElementById("o-addr2")?.focus(), 0); }} />}</>;
}
