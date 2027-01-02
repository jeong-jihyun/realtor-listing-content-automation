import { useEffect, useState, type FormEvent } from "react";
import { LABEL, type Doc, type State } from "../shared/approval.ts";
import type { Blog, Short } from "../shared/draft.ts";
import { dealOf, kindOf, titleOf } from "../shared/listing.ts";
import { src, type Photo } from "../shared/photo.ts";
import { ApiError, api } from "./api";
import { BlogView, ShortView, type states } from "./make";
import { A, Top } from "./ui";

const TABS: [string, string, State[]][] = [["wait", "기다리는 중", ["wait"]], ["fix", "다시 볼 것", ["fix", "stale", "late", "lock"]], ["ok", "승인 완료", ["ok"]]];
export function Approvals({ st, pics }: { st: ReturnType<typeof states>; pics: Photo[] }) {
  const of = (s: State[]) => st.filter((i) => s.includes(i.st)).sort((a, b) => Math.max(b.a!.answered_at, b.a!.created_at) - Math.max(a.a!.answered_at, a.a!.created_at)), [pick, setPick] = useState(""), on = pick || (TABS.find((t) => t[0] !== "wait" && of(t[2]).some((i) => i.a && !i.a.seen && i.a.answered_at)) ?? TABS.find((t) => of(t[2]).length) ?? TABS[0])[0], list = of(TABS.find((t) => t[0] === on)![2]);
  if (!st.some((i) => i.st !== "none")) return <><Top title="승인" /><div className="card sky col" style={{ maxWidth: 640 }}><h3>아직 보낸 승인 요청이 없어요</h3><p>글을 만들고 점검을 통과하면 중개사에게 보낼 링크를 만들 수 있어요.</p><A to="/make" className="btn">글 만들러 가기</A></div></>;
  return <><Top title="승인" sub="중개사에게 보낸 글의 답을 확인해요" /><div className="chips" role="group" aria-label="보기 고르기" style={{ marginBottom: 16 }}>{TABS.map(([k, t, s]) => <button key={k} className="chip" aria-pressed={k === on} onClick={() => setPick(k)}>{t} {of(s).length}</button>)}</div>
    {!list.length && <p className="note">여기에 해당하는 글이 없어요.</p>}
    <div className="gr">{list.map(({ x, l, a, st: s }) => { const p = pics.find((i) => i.listing_id === l.id); return <A key={x.id} to={`/make/${l.id}/${x.type}`} className="card li">{p && <span className="pc"><img src={src(p)} alt="" loading="lazy" /></span>}<div className="hd"><span className="m">{x.type === "blog" ? "블로그" : "숏폼"} · {kindOf(l.data)?.label} {dealOf(l.data)}</span><span className={s === "ok" || s === "wait" ? "bdg" : "bdg no"}>{LABEL[s]}</span></div><h3>{titleOf(l.data)}</h3><p className="m">{s === "fix" ? `${a!.by}: ${a!.note.slice(0, 60)}${a!.note.length > 60 ? "…" : ""}` : s === "ok" ? `${a!.by} 님이 승인했어요` : s === "wait" ? `${new Date(a!.until).toLocaleDateString("ko-KR", { month: "long", day: "numeric" })}까지 열려요` : "눌러서 확인해 주세요"}</p></A>; })}</div></>;
}

/** 중개사가 로그인 없이 여는 화면 */
export function Broker({ token }: { token: string }) {
  const [doc, setDoc] = useState<Doc | null>(null), [view, setView] = useState<"load" | "ask" | "shut">("load"), [msg, setMsg] = useState(""), [code, setCode] = useState(""), [by, setBy] = useState(""), [note, setNote] = useState(""), [fix, setFix] = useState(false), [busy, setBusy] = useState(false), [err, setErr] = useState<Record<string, string>>({}), at = `/ok/${token}`;
  const bad = (e: unknown) => { const x = e as ApiError; if (x.status === 410) { setDoc(null); setView("shut"); } if (x.errors) setErr(x.errors); else setMsg(x.message); };
  const load = () => { setMsg(""); setView("load"); api<Doc | { ask: true }>(at).then((r) => ("ask" in r ? setView("ask") : setDoc(r))).catch((e) => { bad(e); if ((e as ApiError).status !== 410) setView("shut"); }); };
  useEffect(load, []);
  async function run(f: () => Promise<Doc>) { setBusy(true); setMsg(""); setErr({}); try { setDoc(await f()); scrollTo(0, 0); } catch (e) { bad(e); } setBusy(false); }
  const open = (e: FormEvent) => { e.preventDefault(); if (code.length === 4) run(() => api<Doc>(`${at}/open`, "POST", { code })); else setMsg("확인번호 4자리를 넣어 주세요."); };
  const answer = (ok: boolean) => run(() => api<Doc>(`${at}/answer`, "POST", { ok, by, note }));
  const url = (id: string) => (doc?.pics.includes(id) ? `/api${at}/photo/${id}` : ""), kind = doc?.type === "blog" ? "블로그 글" : "숏폼 대본";
  return <div className="bro"><header><span className="logo"><svg viewBox="0 0 32 32" aria-hidden="true"><path className="sk" d="M4 5h24v22H4z" /><path d="M10 27V16l6-5 6 5v11" /></svg>매물한장</span></header><main aria-busy={view === "load" && !doc}>
    {doc ? <><Top title={doc.name} sub={`${doc.office} · ${kind}`} />
        {doc.status === "ok" ? <p className="note" role="status"><b>승인했어요.</b> {doc.by} 님, 확인해 주셔서 고맙습니다. 이제 이 창을 닫아도 돼요.</p> : doc.status === "fix" ? <div className="note" role="status"><b>수정 요청을 보냈어요.</b><p className="pre">{doc.note}</p><p>고친 글은 새 링크로 다시 보내 드려요.</p></div> : <p className="note">광고로 올리기 전의 글이에요. 매물과 다른 내용이 없는지 끝까지 읽고, 맨 아래에서 답해 주세요.</p>}
        {doc.type === "blog" ? <BlogView v={doc.data as Blog} sub={doc.sub} must={doc.lines} url={url} /> : <div style={{ marginTop: 16 }}><ShortView v={doc.data as Short} must={doc.lines} url={url} /></div>}
        {doc.status === "wait" && <section className="card col last"><h2>확인한 결과를 알려 주세요</h2>
          <div className="f"><label htmlFor="o-by">확인한 분 이름</label><input id="o-by" maxLength={20} autoComplete="name" value={by} aria-invalid={!!err.by} onChange={(e) => { setBy(e.target.value); setErr({}); }} />{err.by && <p className="er">{err.by}</p>}</div>
          {fix && <div className="f"><label htmlFor="o-note">고칠 내용</label><textarea id="o-note" rows={4} maxLength={500} placeholder="예: 관리비에 수도료가 들어 있다고 적어 주세요" value={note} aria-invalid={!!err.note} onChange={(e) => { setNote(e.target.value); setErr({}); }} />{err.note && <p className="er">{err.note}</p>}</div>}
          {msg && <p className="note bad" role="alert">{msg}</p>}
          {fix ? <div className="two"><button className="btn s" disabled={busy} onClick={() => setFix(false)}>돌아가기</button><button className="btn" disabled={busy} onClick={() => answer(false)}>수정 요청 보내기</button></div>
            : <><button className="btn" disabled={busy} onClick={() => answer(true)}>이대로 승인하기</button><button className="btn s" disabled={busy} onClick={() => setFix(true)}>고쳐 달라고 하기</button></>}
          <p className="m">이름과 답한 시각, 그때 본 글이 기록으로 남아요.</p></section>}</>
      : view === "ask" ? <><Top title="확인번호를 넣어 주세요" sub="운영자가 따로 알려 드린 숫자 4자리예요" /><form className="card col code" onSubmit={open} style={{ maxWidth: 420 }}><div className="f"><label htmlFor="o-code">확인번호</label><input id="o-code" inputMode="numeric" autoComplete="one-time-code" maxLength={4} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 4))} /></div>{msg && <p className="note bad" role="alert">{msg}</p>}<button className="btn" disabled={busy}>{busy ? "확인하는 중" : "글 보기"}</button></form></>
      : view === "shut" ? <><Top title="열 수 없어요" /><div className="col" style={{ maxWidth: 420 }}><p>{msg}</p><button className="btn s" onClick={load}>다시 열기</button></div></> : null}
  </main></div>;
}
