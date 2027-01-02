import { useEffect, useRef, useState, type ReactNode } from "react";
import { caption, checks, order, paste, script, stamp, TONES, TYPES, type Blog, type Draft, type Scene, type Short, type Tone, type Type } from "../shared/draft.ts";
import { area, dealOf, kindOf, lacks, lines, priceText, titleOf, type Data, type Listing } from "../shared/listing.ts";
import type { Office } from "../shared/office.ts";
import { src, type Photo } from "../shared/photo.ts";
import { LABEL, TRIES, key, stateOf, type Approval, type Log, type State } from "../shared/approval.ts";
import { POST, placeOf, postState, type Post } from "../shared/post.ts";
import { ApiError, api } from "./api";
import { A, Top, toast } from "./ui";

/** 글을 만들기 전에 할 일. 없으면 null */
export const todo = (x: Listing, pics: Photo[]): [string, string, string] | null => {
  const n = lacks(x.data).length, p = pics.filter((i) => !i.checked); const at = `/listings/${x.id}`;
  return n ? [at, `정보 ${n}개를 더 채워 주세요`, "정보 채우기"] : !pics.length ? [at, "사진을 먼저 올려 주세요", "사진 올리기"] : p.length ? [`${at}/photos/${p[0].id}`, `사진 ${p.length}장을 확인해 주세요`, "사진 확인하기"] : null;
};
/** 글마다 지금 승인 상태를 셈합니다 */
export const states = (drafts: Draft[], aps: Approval[], list: Listing[], offices: Office[], pics: Photo[]) => drafts.flatMap((x) => { const l = list.find((i) => i.id === x.listing_id), a = aps.find((i) => i.listing_id === x.listing_id && i.type === x.type); return l ? [{ x, l, a, st: stateOf(a, key(x, l.data, offices.find((o) => o.id === l.data.office), pics)) }] : []; });
/** 올린 글마다 지금 할 일을 셈합니다 */
export const live = (posts: Post[], list: Listing[], all: ReturnType<typeof states>, offices: Office[], pics: Photo[]) => posts.flatMap((p) => { const l = list.find((x) => x.id === p.listing_id), i = all.find((x) => x.l.id === p.listing_id && x.x.type === p.type); return l ? [{ p, l, st: postState(p, !!l.done, i && key(i.x, l.data, offices.find((o) => o.id === l.data.office), pics)), ok: i?.st === "ok" }] : []; });
export type Live = ReturnType<typeof live>;
/** 올린 글 목록. 주소를 적고, 열고, 고치거나 내린 것을 표시합니다 */
export function Posts({ list, url, reload, title = "올린 글" }: { list: Live; url?: string; reload: () => Promise<void>; title?: string }) {
  const [v, setV] = useState(""), [busy, setBusy] = useState(false), [fail, setFail] = useState(""), [del, setDel] = useState("");
  const run = async (f: () => Promise<unknown>, done: string) => { setBusy(true); setFail(""); try { await f(); await reload(); setV(""); setDel(""); toast(done); } catch (e) { setFail((e as Error).message); } setBusy(false); };
  const act = (p: Post, a: string, done: string) => run(() => api(`/posts/${p.id}`, "PUT", { act: a }), done);
  return <section className="card col"><div><h2>{title}</h2>{url && <p className="m" style={{ marginTop: 4 }}>올린 글의 주소를 적어 두면 고치거나 내려야 할 때 알려 드려요.</p>}</div>
    {list.length > 0 && <ul className="posts">{list.map(({ p, st, ok }) => <li key={p.id}><div className="hd" style={{ margin: 0 }}><b>{placeOf(p.url)}</b><span className={st === "edit" || st === "take" ? "bdg no" : "bdg"}>{POST[st]}</span></div><p className="m cutl">{p.url}</p>
      {st === "edit" && <p className="m">{ok ? "앱의 글이 바뀌었어요. 블로그 글도 똑같이 고친 뒤 눌러 주세요." : "앱의 글이 바뀌었거나 승인 전이에요. 승인받은 뒤 블로그 글도 고쳐 주세요."}</p>}{st === "take" && <p className="m">거래가 끝났어요. 블로그에서 글을 지운 뒤 눌러 주세요.</p>}
      <div className="two"><a className="btn s" href={p.url} target="_blank" rel="noreferrer">글 열기</a>{st === "down" ? <button type="button" className="btn s" disabled={busy} onClick={() => act(p, "up", "다시 올린 글로 바꿨어요.")}>다시 올렸어요</button> : st === "edit" && ok ? <button type="button" className="btn s" disabled={busy} onClick={() => act(p, "fixed", "고친 글로 표시했어요.")}>고쳤어요</button> : <button type="button" className="btn s" disabled={busy} onClick={() => act(p, "down", "내린 글로 표시했어요.")}>내렸어요</button>}</div>
      {del === p.id ? <div className="lk"><span className="m">목록에서만 빠져요. 뺄까요?</span><button type="button" disabled={busy} onClick={() => run(() => api(`/posts/${p.id}`, "DELETE"), "주소를 뺐어요.")}>빼기</button><button type="button" onClick={() => setDel("")}>그대로 두기</button></div> : <div className="lk">{st === "edit" && ok && <button type="button" disabled={busy} onClick={() => act(p, "down", "내린 글로 표시했어요.")}>내렸어요</button>}<button type="button" onClick={() => setDel(p.id)}>잘못 적은 주소 빼기</button></div>}</li>)}</ul>}
    {url && <form className="f" onSubmit={(e) => { e.preventDefault(); run(() => api(`${url}/posts`, "POST", { url: v }), "주소를 적어 뒀어요."); }}><label htmlFor="p-url">올린 글 주소</label><div className="zip"><input id="p-url" inputMode="url" maxLength={600} placeholder="https://blog.naver.com/..." value={v} onChange={(e) => { setV(e.target.value); setFail(""); }} /><button className="btn t s" disabled={busy || !v.trim()}>저장</button></div></form>}
    {fail && <p className="note bad" role="alert">{fail}</p>}</section>;
}
export function MakeList({ list, pics, st }: { list: Listing[]; pics: Photo[]; st: ReturnType<typeof states> }) {
  return <><Top title="콘텐츠 제작" sub="매물을 고르면 블로그 글과 숏폼 대본을 만들어요" />
    {!list.length ? <div className="card sky col" style={{ maxWidth: 640 }}><h3>아직 등록한 매물이 없어요</h3><p>매물 정보와 사진이 있어야 글을 만들 수 있어요.</p><A to="/listings/new" className="btn">매물 등록하기</A></div>
      : <div className="gr">{list.map((x) => { const ps = pics.filter((p) => p.listing_id === x.id), t = todo(x, ps), has = TYPES.flatMap(([k, n]) => { const i = st.find((i) => i.l.id === x.id && i.x.type === k); return i ? [`${n} ${LABEL[i.st]}`] : []; }); return <article key={x.id} className="card li mkc">{ps[0] && <span className="pc"><img src={src(ps[0])} alt="" loading="lazy" /></span>}<span className="m">{kindOf(x.data)?.label} {dealOf(x.data)}</span><h3>{titleOf(x.data)}</h3><p className="m">{t ? t[1] : has.length ? has.join(" · ") : "바로 만들 수 있어요"}</p>{t ? <A to={t[0]} className="btn s">{t[2]}</A> : <div className="two">{TYPES.map(([k, n]) => <A key={k} to={`/make/${x.id}/${k}`} className="btn s">{n}</A>)}</div>}</article>; })}</div>}</>;
}

/** 서식이 있는 글과 없는 글을 함께 복사합니다. 붙여넣는 곳이 알아서 고릅니다 */
async function copy(text: string, html?: string) {
  try { if (html && "ClipboardItem" in window) await navigator.clipboard.write([new ClipboardItem({ "text/html": new Blob([html], { type: "text/html" }), "text/plain": new Blob([text], { type: "text/plain" }) })]); else await navigator.clipboard.writeText(text); return true; } catch { /* 아래 옛 방식으로 다시 해 봅니다 */ }
  const f = (e: ClipboardEvent) => { e.preventDefault(); e.clipboardData?.setData("text/plain", text); if (html) e.clipboardData?.setData("text/html", html); };
  document.addEventListener("copy", f); try { return document.execCommand("copy"); } finally { document.removeEventListener("copy", f); }
}
const apple = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

export function Make({ item, type, office, pics, draft, put, ap, setAp, posts, reload }: { posts: Live; reload: () => Promise<void>; item: Listing; type: Type; office?: Office; pics: Photo[]; draft?: Draft; put: (d: Draft) => void; ap?: Approval; setAp: (a: Approval) => void }) {
  const d = item.data, url = `/listings/${item.id}/drafts/${type}`, wait = todo(item, pics), [busy, setBusy] = useState(false), [fail, setFail] = useState(""), [tone, setTone] = useState<Tone>(draft?.tone ?? "talk"), [again, setAgain] = useState(false), [made, setMade] = useState(0), held = !!draft && stateOf(ap, key(draft, d, office, pics)) === "wait";
  const head = <><Top title={titleOf(d)} sub="콘텐츠 제작" back="/make" /><div className="chips" role="group" aria-label="종류 고르기" style={{ marginBottom: 16 }}>{TYPES.map(([k, n]) => <A key={k} to={`/make/${item.id}/${k}`} className="chip" aria-current={k === type ? "page" : undefined}>{n}</A>)}</div></>;
  async function make() {
    setBusy(true); setFail("");
    try { put(await api<Draft>(`/listings/${item.id}/drafts/${type}`, "POST", { tone })); gone.delete(url); setAgain(false); setMade((n) => n + 1); scrollTo(0, 0); toast("초안을 만들었어요. 읽어 보고 고쳐 주세요."); } catch (e) { setFail((e as ApiError).message); }
    setBusy(false);
  }
  const form = <><div className="col" style={{ gap: 8 }} role="group" aria-label="말투"><b>말투</b><div className="tone">{TONES.map(([k, n, ex]) => <button key={k} type="button" className="chip" aria-pressed={tone === k} disabled={busy} onClick={() => setTone(k)}><span>{n}</span><small>{ex}</small></button>)}</div></div>
    {fail && <p className="note bad" role="alert">{fail}</p>}
    <button type="button" className="btn" disabled={busy} onClick={make}>{busy ? "AI가 쓰는 중이에요" : draft ? "새로 만들기" : "초안 만들기"}</button>{busy && <p className="m" role="status">1분 안팎이 걸려요. 이 화면을 닫지 마세요.</p>}</>;
  const mine = <Posts list={posts} url={draft || posts.length ? url : undefined} reload={reload} />, past = <>{posts.length > 0 && mine}<History url={url} at={`${posts.length}`} /></>, side = (x: ReactNode) => <div className="col" style={{ maxWidth: 640 }}>{x}{past}</div>;
  if (item.done) return <>{head}{side(<div className="card sky col"><h2>거래가 끝난 매물이에요</h2><p>새 글을 만들거나 복사할 수 없어요. 다시 광고하려면 매물 화면에서 거래 중으로 되돌려 주세요.</p><A to={`/listings/${item.id}`} className="btn">매물 보기</A></div>)}</>;
  if (wait && !draft) return <>{head}{side(<div className="card sky col"><h2>아직 만들 수 없어요</h2><p>{wait[1]}</p><A to={wait[0]} className="btn">{wait[2]}</A></div>)}</>;
  if (!draft) return <>{head}{side(<div className="card col"><div><h2>{type === "blog" ? "블로그 글 만들기" : "숏폼 대본 만들기"}</h2><p style={{ marginTop: 6 }}>{type === "blog" ? "2,500자 안팎의 글을 쓰고 사진을 나눠 넣어요." : "30초 영상의 장면, 자막, 읽을 말을 만들어요."} 매물 정보에 적힌 사실만 쓰도록 하고, 꼭 표시할 정보는 앱이 그대로 붙여요.</p></div>{form}<p className="m">지번, 호수, 메모, 사무소 정보와 사진은 AI에 보내지 않아요.</p></div>)}</>;
  return <>{head}<Editor key={`${draft.id}${made}`} {...{ d, office, pics, draft, put, ap, setAp }} url={url} mine={mine} kill={<Kill url={url} type={type} held={held} reload={reload} />} held={held} redo={held ? null : <section className="card col"><div><h3>처음부터 다시 쓰기</h3><p className="m">지금 글은 사라져요.</p></div>{wait ? <A to={wait[0]} className="btn s">{wait[2]}</A> : again ? <>{form}<button type="button" className="btn s" disabled={busy} onClick={() => setAgain(false)}>그대로 두기</button></> : <button type="button" className="btn s" onClick={() => setAgain(true)}>다시 쓰기</button>}</section>} /></>;
}

/** 글만 지우기 */
function Kill({ url, type, held, reload }: { url: string; type: Type; held: boolean; reload: () => Promise<void> }) {
  const [ask, setAsk] = useState(false), [busy, setBusy] = useState(false), n = type === "blog" ? "블로그 글" : "숏폼 대본";
  async function run() { setBusy(true); try { await api(url, "DELETE"); gone.add(url); await reload(); scrollTo(0, 0); toast(`${n}을 지웠어요.`); } catch (e) { toast((e as Error).message); setBusy(false); } }
  return <section id="kill" className="card col"><div><h3>{n} 지우기</h3><p className="m">매물과 승인 기록은 남아요. 블로그에 올린 글은 지워지지 않아요.</p></div>{ask ? <><p className="note bad">{held ? "중개사에게 보낸 링크도 닫혀요. " : ""}되돌릴 수 없어요. 지울까요?</p><div className="two"><button type="button" className="btn s" disabled={busy} onClick={() => setAsk(false)}>그대로 두기</button><button type="button" className="btn bad" disabled={busy} onClick={run}>지우기</button></div></> : <button type="button" className="btn s" onClick={() => setAsk(true)}>글 지우기</button>}</section>;
}
/** 지운 글을 화면을 닫으며 다시 저장하지 않도록 기억합니다 */
const gone = new Set<string>();
type EP = { d: Data; office?: Office; pics: Photo[]; draft: Draft; put: (d: Draft) => void; url: string; redo: ReactNode; mine: ReactNode; kill: ReactNode; held: boolean; ap?: Approval; setAp: (a: Approval) => void };
function Editor({ d, office, pics, draft, put, url, redo, mine, kill, held, ap, setAp }: EP) {
  const [v, setV] = useState(draft.data), [edit, setEdit] = useState(false), [note, setNote] = useState(""), [seen, setSeen] = useState(false), [saving, setSaving] = useState("");
  const ver = useRef(draft.ver), now = useRef(v), dirty = useRef(false), line = useRef<Promise<unknown>>(Promise.resolve()), timer = useRef(0), blog = draft.type === "blog", has = pics.filter((p) => p.checked).map((p) => p.id), x = { ...draft, data: v };
  // 적는 동안 스스로 저장합니다. 앞의 저장이 끝난 뒤에 다음 것을 보냅니다
  const send = (fit = false) => { clearTimeout(timer.current); if ((!dirty.current && !fit) || gone.has(url)) return line.current; dirty.current = false; return (line.current = line.current.then(async () => { try { const r = await api<Draft>(url, "PUT", { data: now.current, ver: ver.current, fit }); ver.current = r.ver; put(r); setNote(dirty.current ? "" : "저장했어요"); } catch (e) { dirty.current = true; setNote((e as Error).message); } })); };
  const change = (n: Blog | Short) => { now.current = n; setV(n); dirty.current = true; setNote(""); setSeen(false); clearTimeout(timer.current); timer.current = window.setTimeout(() => send(), 900); };
  useEffect(() => { const f = (e: BeforeUnloadEvent) => { if (dirty.current) { send(); e.preventDefault(); } }; addEventListener("beforeunload", f); return () => { removeEventListener("beforeunload", f); send(); }; }, []);
  const st = stateOf(ap, key(draft, d, office, pics)), same = draft.data === v || JSON.stringify(draft.data) === JSON.stringify(v), now2: State = st === "ok" && !same ? "stale" : st;
  const ck = checks(x, d, office), stop = ck.some((c) => !c.ok && c.stop), stale = draft.base !== stamp(d, office), can = !stop && now2 === "ok", ids = order(v).filter((i) => has.includes(i)), miss = has.filter((i) => !ids.includes(i)).length;
  const url1 = (id: string) => { const p = pics.find((i) => i.id === id && i.checked); return p ? src(p) : ""; };
  const give = async (text: string, name: string, html?: string) => toast((await copy(text, html)) ? `${name} 복사했어요.` : "복사하지 못했어요. 글을 길게 눌러 직접 복사해 주세요.");
  async function photos() {
    setSaving("사진을 준비하는 중");
    try {
      const fs = await Promise.all(ids.map(async (id, i) => { const r = await fetch(src(pics.find((p) => p.id === id)!)); if (!r.ok) throw new Error(); return new File([await r.blob()], `${String(i + 1).padStart(2, "0")}.jpg`, { type: "image/jpeg" }); }));
      if (apple() && navigator.canShare?.({ files: fs })) await navigator.share({ files: fs });
      else for (const f of fs) { const a = document.createElement("a"), u = URL.createObjectURL(f); a.href = u; a.download = f.name; a.click(); setTimeout(() => URL.revokeObjectURL(u), 60000); await new Promise((r) => setTimeout(r, 350)); }
      toast(`사진 ${fs.length}장을 저장했어요.`);
    } catch (e) { if ((e as Error).name !== "AbortError") toast("사진을 저장하지 못했어요. 다시 눌러 주세요."); }
    setSaving("");
  }
  const C = ({ t, onClick }: { t: string; onClick: () => void }) => <button type="button" className="btn s" disabled={!can} onClick={onClick}>{t}</button>;
  const p = blog ? paste(v as Blog, d, office, has) : null;
  return <div className="lv"><div className="col">
    <div className="hd" style={{ margin: 0 }}><div className="chips" role="group" aria-label="보기 고르기"><button className="chip" aria-pressed={!edit} onClick={() => { send(); setEdit(false); }}>완성 모습</button><button className="chip" aria-pressed={edit && !held} disabled={held} onClick={() => setEdit(true)}>글 고치기</button><button className="chip" onClick={() => document.getElementById("kill")?.scrollIntoView({ behavior: "smooth", block: "center" })}>지우기</button></div><span className="m" role="status">{note}</span></div>
    {edit && now2 === "ok" && <p className="note">고치면 승인이 풀려서 다시 승인받아야 해요.</p>}
    {edit && !held ? blog ? <BlogEdit v={v as Blog} pics={pics.filter((i) => i.checked)} set={change} /> : <ShortEdit v={v as Short} pics={pics.filter((i) => i.checked)} set={change} /> : blog ? <BlogView v={v as Blog} sub={[area(d.jibun), priceText(d)].filter(Boolean).join(" · ")} must={lines(d, office)} url={url1} /> : <ShortView v={v as Short} url={url1} />}
  </div><div className="col">
    <section className="card col"><h2>{ck.every((c) => c.ok) ? "점검을 통과했어요" : `${ck.filter((c) => !c.ok).length}가지를 봐 주세요`}</h2><ul className="ckl">{ck.map((c) => <li key={c.t} className={c.ok ? "" : c.stop ? "no" : "see1"}><svg className="i" viewBox="0 0 24 24" aria-hidden="true"><path d={c.ok ? "M4 12.500 9.500 18 20 6.500" : "M12 4 2.800 20h18.400zM12 10v4m0 3h.01"} /></svg><div><b>{c.t}</b><span className="sr">{c.ok ? " 통과" : " 확인 필요"}</span>{!c.ok && <p>{c.why}</p>}</div></li>)}</ul>
      {stale && <button type="button" className="btn s" onClick={() => send(true)}>바뀐 정보에 맞췄어요</button>}{miss > 0 && <p className="m">글에 넣지 않은 사진이 {miss}장 있어요.</p>}</section>
    <Ask {...{ st: now2, ap, setAp, url, stop, seen, setSeen }} name={titleOf(d)} kind={blog ? "블로그 글" : "숏폼 대본"} before={async () => { await send(); if (dirty.current) throw new Error("글을 저장하지 못했어요. 잠시 뒤 다시 해 주세요."); return ver.current; }} />
    <section className="card col"><h2>{blog ? "복사해서 붙여넣기" : "대본 복사하기"}</h2>{!can && <p className="note">중개사가 승인하면 복사할 수 있어요.</p>}
      {blog ? <><div className="two"><C t="제목 복사" onClick={() => give(v.title, "제목을")} /><C t="본문 복사" onClick={() => give(p!.text, "본문을", p!.html)} /><C t="태그 복사" onClick={() => give(v.tags.map((t) => `#${t}`).join(" "), "태그를")} /><button type="button" className="btn s" disabled={!can || !!saving || !ids.length} onClick={photos}>{saving || `사진 ${ids.length}장 저장`}</button></div>
        <p className="m">본문의 [사진 1] 자리에 01.jpg를 넣으면 돼요. 얼굴과 번호를 가린 사진이에요.</p>
        <div className="two"><a className="btn s" href="https://blog.naver.com/GoBlogWrite.naver" target="_blank" rel="noreferrer">네이버 글쓰기</a><a className="btn s" href="https://www.tistory.com/" target="_blank" rel="noreferrer">티스토리 열기</a></div></>
        : <><div className="two"><C t="대본 복사" onClick={() => give(script(v as Short, has), "대본을")} /><C t="설명글 복사" onClick={() => give(caption(v as Short, d, office), "설명글을")} /></div><button type="button" className="btn s" disabled={!can || !!saving || !ids.length} onClick={photos}>{saving || `사진 ${ids.length}장 저장`}</button><p className="m">영상을 올릴 때 설명글을 함께 넣어 주세요. 꼭 표시할 정보와 태그가 들어 있어요.</p></>}
      <p className="m">점검은 빠진 것을 찾아 주는 도구예요. 광고가 법에 맞는지 보증하지는 않아요.</p></section>
    {mine}<History url={url} at={`${draft.ver}${ap?.id}${ap?.status}`} />{redo}{kill}</div></div>;
}
const when = (t: number) => new Date(t).toLocaleString("ko-KR", { month: "long", day: "numeric", hour: "numeric", minute: "2-digit" });
type AP = { st: State; ap?: Approval; setAp: (a: Approval) => void; url: string; stop: boolean; seen: boolean; setSeen: (b: boolean) => void; name: string; kind: string; before: () => Promise<number> };
/** 중개사에게 승인을 부탁하고 결과를 보는 칸 */
function Ask({ st, ap, setAp, url, stop, seen, setSeen, name, kind, before }: AP) {
  const [busy, setBusy] = useState(false), [fail, setFail] = useState(""), link = ap ? `${location.origin}/ok/${ap.token}` : "";
  const run = async (f: () => Promise<Approval>, done: string) => { setBusy(true); setFail(""); try { setAp(await f()); setSeen(false); toast(done); } catch (e) { setFail((e as Error).message); } setBusy(false); };
  useEffect(() => { if (ap && !ap.seen && (ap.status === "ok" || ap.status === "fix")) api(`/approvals/${ap.id}/seen`, "PUT", {}).then(() => setAp({ ...ap, seen: 1 })).catch(() => {}); }, [ap?.id, ap?.status]);
  const say = ap && `${name} ${kind}을 확인해 주세요.\n${link}\n${when(ap.until)}까지 열려요. 확인번호는 따로 알려 드릴게요.`;
  const put = async (t: string, m: string) => toast((await copy(t)) ? m : "복사하지 못했어요. 글자를 길게 눌러 복사해 주세요.");
  return <section className="card col"><div className="hd" style={{ margin: 0 }}><h2>중개사 승인</h2><span className={st === "ok" || st === "wait" || st === "none" ? "bdg" : "bdg no"}>{LABEL[st]}</span></div>
    {st === "wait" && ap ? <><div className="cd"><p className="m">확인번호</p><b>{ap.code}</b></div><p className="m">링크와 확인번호를 따로 보내면 더 안전해요. {when(ap.until)}까지 열리고, 번호를 {TRIES}번 틀리면 잠겨요.</p>
        <div className="two"><button type="button" className="btn" onClick={() => put(say!, "보낼 글을 복사했어요.")}>링크 복사</button><button type="button" className="btn" onClick={() => put(`매물한장 확인번호는 ${ap.code}이에요.`, "확인번호를 복사했어요.")}>번호 복사</button></div>
        <button type="button" className="btn s" disabled={busy} onClick={() => run(() => api<Approval>(`${url}/ask`, "DELETE"), "승인 요청을 취소했어요.")}>요청 취소하고 고치기</button></>
      : st === "ok" && ap ? <p><b>{ap.by}</b> 님이 {when(ap.answered_at)}에 승인했어요.</p>
      : <>{st === "fix" && ap && <div className="note bad"><b>{ap.by} 님의 요청</b><p className="pre">{ap.note}</p></div>}
        {st === "stale" && <p className="note">승인을 부탁한 뒤에 글, 사진이나 매물 정보가 바뀌었어요. 다시 승인받아 주세요.</p>}{st === "late" && <p className="note">답이 없이 기한이 지났어요. 새 링크를 보내 주세요.</p>}{st === "lock" && <p className="note bad">확인번호를 {TRIES}번 틀려 링크가 잠겼어요. 새 링크를 보내 주세요.</p>}
        {stop && <p className="m">위 점검에서 빨간 항목을 고치면 보낼 수 있어요.</p>}
        <label className="ck"><input type="checkbox" checked={seen} disabled={stop} onChange={(e) => setSeen(e.target.checked)} />매물 정보와 직접 비교해 봤어요</label>
        <button type="button" className="btn" disabled={stop || !seen || busy} onClick={() => run(async () => api<Approval>(`${url}/ask`, "POST", { ver: await before() }), "링크를 만들었어요. 중개사에게 보내 주세요.")}>{busy ? "만드는 중" : st === "none" ? "승인 요청하기" : "다시 승인 요청하기"}</button></>}
    {fail && <p className="note bad" role="alert">{fail}</p>}</section>;
}
function History({ url, at }: { url: string; at: string }) {
  const [list, setList] = useState<Log[]>([]);
  useEffect(() => { let on = true; api<Log[]>(`${url}/log`).then((l) => on && setList(l)).catch(() => {}); return () => { on = false; }; }, [at]);
  return list.length ? <section className="card col"><h2>그동안의 기록</h2><ul className="logs">{list.map((l) => <li key={l.id}><div><b>{l.act}</b><span className="m">{l.who} · {when(l.at)}</span></div>{l.note && <p className="pre">{l.note}</p>}{l.text && <details><summary>그때 본 글</summary><p className="pre m">{l.text}</p></details>}</li>)}</ul></section> : null;
}
const Must = ({ list }: { list: [string, string][] }) => <div className="must"><h3>매물 표시사항</h3><dl>{list.map(([k, t]) => <div key={k}><dt>{k}</dt><dd className={t ? "" : "emp"}>{t || "아직 없음"}</dd></div>)}</dl></div>;
export function BlogView({ v, sub, must, url }: { v: Blog; sub: string; must: [string, string][]; url: (id: string) => string }) {
  return <article className="blog"><h2>{v.title}</h2><p className="m">{sub}</p>{v.parts.map((p, i) => <section key={i}>{p.h && <h3>{p.h}</h3>}<p>{p.p}</p>{p.pics.filter(url).map((x) => <img key={x} src={url(x)} alt="" loading="lazy" />)}</section>)}<Must list={must} /><p className="tg">{v.tags.map((t) => `#${t}`).join(" ")}</p></article>;
}
export function ShortView({ v, url, must }: { v: Short; url: (id: string) => string; must?: [string, string][] }) {
  const [i, setI] = useState(0), [play, setPlay] = useState(false), n = v.scenes.length, s = v.scenes[Math.min(i, n - 1)], ph = url(s.pic);
  useEffect(() => { if (!play) return; const t = setTimeout(() => (i < n - 1 ? setI(i + 1) : (setPlay(false), setI(0))), s.sec * 1000); return () => clearTimeout(t); }, [play, i]);
  return <div className="col"><h2>{v.title}</h2><div className="phone">{ph && <img key={`${i}${ph}`} src={ph} alt="" />}<div className="pg">{v.scenes.map((_, k) => <i key={k} className={k <= i ? "on" : ""} />)}</div><b>{s.cap}</b><div className="tp"><button aria-label="앞 장면" onClick={() => { setPlay(false); setI(Math.max(0, i - 1)); }} /><button aria-label="다음 장면" onClick={() => { setPlay(false); setI(Math.min(n - 1, i + 1)); }} /></div></div>
    <button type="button" className="btn s" style={{ maxWidth: 300, justifySelf: "center" }} onClick={() => { if (!play && i === n - 1) setI(0); setPlay(!play); }}>{play ? "멈추기" : "30초 미리 보기"}</button>
    <ol className="cuts">{v.scenes.map((x, k) => { const q = url(x.pic); return <li key={k}><span className="pc">{q && <img src={q} alt="" loading="lazy" />}</span><div><p className="m">{k + 1}번째 장면 · {x.sec}초</p><b>{x.cap}</b><p>{x.say}</p></div></li>; })}</ol>{must && <Must list={must} />}<p className="tg">{v.tags.map((t) => `#${t}`).join(" ")}</p></div>;
}
const swap = <T,>(l: T[], i: number, n: Partial<T>) => l.map((x, k) => (k === i ? { ...x, ...n } : x));
const Grow = ({ id, value, max, set }: { id: string; value: string; max: number; set: (s: string) => void }) => { const r = useRef<HTMLTextAreaElement>(null); useEffect(() => { const e = r.current; if (e) { e.style.height = "auto"; e.style.height = `${e.scrollHeight + 2}px`; } }, [value]); return <textarea ref={r} id={id} rows={3} maxLength={max} value={value} onChange={(e) => set(e.target.value)} />; };
const Pick = ({ pics, on, flip }: { pics: Photo[]; on: string[]; flip: (id: string) => void }) => <div className="strip">{pics.map((p, i) => <button key={p.id} type="button" aria-pressed={on.includes(p.id)} aria-label={`${i + 1}번째 사진`} onClick={() => flip(p.id)}><img src={src(p)} alt="" loading="lazy" /></button>)}</div>;
/** 태그는 적는 동안 글자 그대로 두고, 저장할 값만 나눕니다 */
function Tags({ tags, set }: { tags: string[]; set: (t: string[]) => void }) { const [s, setS] = useState(tags.join(" ")); return <div className="f"><label htmlFor="d-tags">태그 (띄어쓰기로 나눠요)</label><input id="d-tags" maxLength={300} value={s} onChange={(e) => { setS(e.target.value); set([...new Set(e.target.value.split(/[\s,#]+/).filter(Boolean))].slice(0, 15)); }} /></div>; }
function BlogEdit({ v, pics, set }: { v: Blog; pics: Photo[]; set: (v: Blog) => void }) {
  const P = (i: number, n: Partial<Blog["parts"][0]>) => set({ ...v, parts: swap(v.parts, i, n) });
  return <><div className="f"><label htmlFor="d-title">제목</label><input id="d-title" maxLength={80} value={v.title} onChange={(e) => set({ ...v, title: e.target.value })} /></div>
    {v.parts.map((p, i) => <section key={i} className="card col"><div className="f"><label htmlFor={`d-h${i}`}>{i ? "소제목" : "소제목 (첫 부분은 비워 둬도 돼요)"}</label><input id={`d-h${i}`} maxLength={60} value={p.h} onChange={(e) => P(i, { h: e.target.value })} /></div><div className="f"><label htmlFor={`d-p${i}`}>본문</label><Grow id={`d-p${i}`} value={p.p} max={2000} set={(s) => P(i, { p: s })} /></div>
      <div className="f"><span className="lb">이 글 아래에 넣을 사진</span><Pick pics={pics} on={p.pics} flip={(id) => set({ ...v, parts: v.parts.map((q, k) => ({ ...q, pics: k === i && !q.pics.includes(id) ? [...q.pics, id] : q.pics.filter((y) => y !== id) })) })} /></div>
      <div className="two"><button type="button" className="btn s" disabled={!i} onClick={() => { const l = [...v.parts]; [l[i - 1], l[i]] = [l[i], l[i - 1]]; set({ ...v, parts: l }); }}>위로 옮기기</button><button type="button" className="btn s" disabled={v.parts.length < 2} onClick={() => set({ ...v, parts: v.parts.filter((_, k) => k !== i) })}>이 부분 빼기</button></div></section>)}
    <button type="button" className="btn s" disabled={v.parts.length > 11} onClick={() => set({ ...v, parts: [...v.parts, { h: "새 소제목", p: "", pics: [] }] })}>부분 더하기</button><Tags tags={v.tags} set={(tags) => set({ ...v, tags })} /></>;
}
function ShortEdit({ v, pics, set }: { v: Short; pics: Photo[]; set: (v: Short) => void }) {
  const P = (i: number, n: Partial<Scene>) => set({ ...v, scenes: swap(v.scenes, i, n) });
  return <><div className="f"><label htmlFor="d-title">제목</label><input id="d-title" maxLength={80} value={v.title} onChange={(e) => set({ ...v, title: e.target.value })} /></div>
    {v.scenes.map((s, i) => <section key={i} className="card col"><h3>{i + 1}번째 장면</h3><div className="f"><label htmlFor={`d-c${i}`}>자막</label><input id={`d-c${i}`} maxLength={60} value={s.cap} onChange={(e) => P(i, { cap: e.target.value })} /></div><div className="f"><label htmlFor={`d-s${i}`}>읽을 말</label><Grow id={`d-s${i}`} value={s.say} max={200} set={(t) => P(i, { say: t })} /></div><div className="f"><span className="lb">사진</span><Pick pics={pics} on={[s.pic]} flip={(id) => P(i, { pic: id })} /></div></section>)}<Tags tags={v.tags} set={(tags) => set({ ...v, tags })} /></>;
}
