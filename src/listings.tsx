import { Posts, type Live } from "./make";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { DEALS, DIRS, FEES, JIMOK, KINDS, SRCS, area, clean, dealOf, kindOf, lacks, lines, needItems, num, priceText, titleOf, won, whole, wrong, type Data, type Listing } from "../shared/listing.ts";
import type { Office } from "../shared/office.ts";
import { src, type Photo } from "../shared/photo.ts";
import { Photos } from "./photos";
import { ApiError, api } from "./api";
import { LedgerBox } from "./ledger";
import { AddressSearch } from "./address";
import { A, Top, go, toast } from "./ui";
const KEY = "mh_draft:"; // 적던 내용. 이 창을 닫거나 로그아웃하면 사라집니다
const keep = { get: (id: string): Data | null => { try { return JSON.parse(sessionStorage.getItem(KEY + id) ?? "null"); } catch { return null; } }, set: (id: string, d: Data) => { try { sessionStorage.setItem(KEY + id, JSON.stringify(d)); } catch { /* 저장 공간을 못 쓰면 그냥 넘어갑니다 */ } }, del: (id: string) => { try { sessionStorage.removeItem(KEY + id); } catch { /* 위와 같음 */ } } };
export const Forget = () => { try { Object.keys(sessionStorage).filter((k) => k.startsWith(KEY)).forEach((k) => sessionStorage.removeItem(k)); } catch { /* 위와 같음 */ } };
const today = () => { const d = new Date(); return new Date(+d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
const Badge = ({ n }: { n: number }) => <span className={n ? "bdg no" : "bdg"}>{n ? `${n}개 더 필요` : "다 채웠어요"}</span>;

export function Listings({ list, offices, pics }: { list: Listing[]; offices: Office[]; pics: Photo[] }) {
  const [f, setF] = useState("all"), all = list.map((x) => ({ ...x, n: lacks(x.data).length })), rows = all.filter((x) => !x.done), end = all.filter((x) => x.done), shown = f === "end" ? end : rows.filter((x) => f === "all" || (f === "done" ? !x.n : x.n));
  if (!offices.length) return <><Top title="매물" /><div className="card sky col" style={{ maxWidth: 640 }}><h3>중개사무소를 먼저 등록해 주세요</h3><p>매물 광고에는 중개사무소 정보가 꼭 들어가야 해요.</p><A to="/settings/offices/new" className="btn">사무소 등록하기</A></div></>;
  return <><div className="hd top"><h1>매물 {list.length}건</h1><A to="/listings/new">새로 등록</A></div>
    {!list.length ? <div className="card sky col" style={{ maxWidth: 640 }}><h3>아직 등록한 매물이 없어요</h3><p>모르는 항목은 비워 두고 저장한 뒤 나중에 채울 수 있어요.</p><A to="/listings/new" className="btn">매물 등록하기</A></div> : <>
      <div className="chips" role="group" aria-label="보기 고르기">{[["all", "거래 중", rows.length], ["lack", "더 채울 것", rows.filter((x) => x.n).length], ["done", "다 채운 것", rows.filter((x) => !x.n).length], ["end", "거래 완료", end.length]].map(([k, t, n]) => <button key={k} className="chip" aria-pressed={f === k} onClick={() => setF(String(k))}>{t} {n}</button>)}</div>
      {!shown.length && <p className="note">여기에 해당하는 매물이 없어요.</p>}
      <div className="gr">{shown.map((x) => <A key={x.id} to={`/listings/${x.id}`} className="card li">{((p) => p && <span className="pc"><img src={src(p)} alt="" loading="lazy" /></span>)(pics.find((p) => p.listing_id === x.id))}<div className="hd"><span className="m">{kindOf(x.data)?.label} {dealOf(x.data)}</span>{x.done ? <span className="bdg">거래 완료</span> : <Badge n={x.n} />}</div><h3>{titleOf(x.data)}</h3><b>{priceText(x.data) || "가격을 아직 안 적었어요"}</b><p className="m">{[area(x.data.jibun), x.data.area && `${x.data.area}㎡`].filter(Boolean).join(" · ") || "주소와 면적을 아직 안 적었어요"}</p></A>)}</div></>}</>;
}
export function ListingView({ item, office, pics, reload, posts }: { posts: Live; item: Listing; office?: Office; pics: Photo[]; reload: () => Promise<void> }) {
  const d = item.data, lack = lacks(d), [ask, setAsk] = useState(false), [busy, setBusy] = useState(false);
  async function remove() { setBusy(true); try { await api(`/listings/${item.id}`, "DELETE"); keep.del(item.id); await reload(); go("/listings", true); toast("매물을 지웠어요."); } catch (e) { toast((e as Error).message); setBusy(false); } }
  return <><Top title={titleOf(d)} sub={`${kindOf(d)?.label} ${dealOf(d)}`} back="/listings" />
    <div className="lv"><div className="col">
      <Photos listing={item.id} list={pics} reload={reload} />
      {item.done ? <div className="card sky col"><h2>거래가 끝난 매물이에요</h2><p>{posts.some((x) => x.st === "take") ? "올린 글을 블로그에서 내려 주세요. 거래가 끝난 매물의 광고를 그대로 두면 안 돼요." : posts.length ? "올린 글을 모두 내렸어요." : "올린 글로 적어 둔 주소가 없어요. 블로그에 올렸다면 직접 내려 주세요."}</p></div> : lack.length ? <div className="card col lack"><h2>{lack.length}개를 더 채워 주세요</h2><p>비어 있으면 광고 글을 만들 수 없어요.</p><div className="chips">{lack.map((x) => <A key={x.label} to={`/listings/${item.id}/edit?f=${x.k}`} className="chip">{x.label}</A>)}</div></div>
        : <div className="card col lack"><h2>광고 글 만들기</h2><p>{!pics.length ? "필요한 항목을 모두 채웠어요. 사진을 올리면 글을 만들 수 있어요." : pics.some((p) => !p.checked) ? "사진을 모두 확인하면 글을 만들 수 있어요." : "이 매물로 블로그 글과 숏폼 대본을 만들 수 있어요."}</p>{pics.length > 0 && pics.every((p) => p.checked) && <div className="two"><A to={`/make/${item.id}/blog`} className="btn s">블로그</A><A to={`/make/${item.id}/short`} className="btn s">숏폼</A></div>}</div>}
      <section className="card of"><div><h2>광고에 나오는 정보</h2><dl>{lines(d, office).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v || <span className="emp">아직 없음</span>}</dd></div>)}</dl></div></section></div>
      <div className="col">{posts.length > 0 && <Posts list={posts} reload={reload} />}<section className="card of"><div><h2>우리만 보는 정보</h2><dl>{([["도로명 주소", d.road], ["호수", d.ho && `${d.ho.replace(/호$/, "")}호`], ["특징", d.point], ["확인", d.src && d.checked && `${d.src} · ${d.checked}`], ["메모", d.memo]] as [string, string][]).map(([k, v]) => <div key={k}><dt>{k}</dt><dd className="pre">{v || <span className="emp">없음</span>}</dd></div>)}</dl></div></section>
        <Done item={item} reload={reload} n={posts.filter((x) => x.st !== "down").length} />
        {ask ? <><p className="note bad">{pics.length ? `사진 ${pics.length}장도 함께 지워지고 ` : "지우면 "}되돌릴 수 없어요. 지울까요?</p><div className="two" ref={(el) => el?.scrollIntoView({ block: "center" })}><button className="btn s t" onClick={() => setAsk(false)}>그대로 두기</button><button className="btn bad t" disabled={busy} onClick={remove}>지우기</button></div></> : <div className="two"><A to={`/listings/${item.id}/edit`} className="btn t">고치기</A><button className="btn s t" onClick={() => setAsk(true)}>지우기</button></div>}</div></div></>;
}
function Done({ item, reload, n }: { item: Listing; reload: () => Promise<void>; n: number }) {
  const [ask, setAsk] = useState(false), [busy, setBusy] = useState(false);
  const run = async (done: boolean) => { setBusy(true); try { await api(`/listings/${item.id}/done`, "PUT", { done }); await reload(); setAsk(false); scrollTo(0, 0); toast(done ? "거래 완료로 바꿨어요." : "거래 중으로 되돌렸어요."); } catch (e) { toast((e as Error).message); } setBusy(false); };
  return <section className="card col"><div><h2>{item.done ? "거래 완료" : "거래가 끝났나요"}</h2><p className="m" style={{ marginTop: 4 }}>{item.done ? `${new Date(item.done).toLocaleDateString("ko-KR", { month: "long", day: "numeric" })}에 표시했어요.` : "누르면 내려야 할 글을 홈에서 알려 드려요."}</p></div>
    {item.done ? <button type="button" className="btn s" disabled={busy} onClick={() => run(false)}>거래 중으로 되돌리기</button> : ask ? <><p className="note">{n ? `올린 글 ${n}개를 내려야 해요. ` : ""}새 글을 만들 수 없고, 중개사가 보고 있는 링크도 닫혀요.</p><div className="two"><button type="button" className="btn s" onClick={() => setAsk(false)}>그대로 두기</button><button type="button" className="btn" disabled={busy} onClick={() => run(true)}>거래 완료하기</button></div></> : <button type="button" className="btn s" onClick={() => setAsk(true)}>거래 완료로 바꾸기</button>}</section>;
}
export function ListingForm({ item, offices, reload }: { item?: Listing; offices: Office[]; reload: () => Promise<void> }) {
  const id = item?.id ?? "new", first = (): Data => item?.data ?? (offices.length === 1 ? { office: offices[0].id } : {});
  const [old, setOld] = useState(() => !!keep.get(id)), [v, set] = useState<Data>(() => keep.get(id) ?? first()), [err, setErr] = useState<Record<string, string>>({}), [fail, setFail] = useState(""), [busy, setBusy] = useState(false), [find, setFind] = useState(false);
  const back = item ? `/listings/${id}` : "/listings", d = clean(v), g = kindOf(d)?.group, lack = d.kind && d.deal ? lacks(d) : [], month = v.deal === "month";
  const jump = (k: string) => { const el = document.getElementById(`l-${k}`); el?.scrollIntoView({ block: "center" }); (el?.matches("input,select,textarea") ? el : el?.querySelector<HTMLElement>("input,select,textarea,button"))?.focus({ preventScroll: true }); };
  useEffect(() => { const k = new URLSearchParams(location.search).get("f"); if (k) setTimeout(() => jump(k), 50); }, []);
  const put = (x: Data) => { const n = { ...v, ...x }; set(n); keep.set(id, n); setErr((e) => { const m = { ...e }; for (const k in x) delete m[k]; return m; }); };
  const reset = () => { keep.del(id); set(first()); setErr({}); setOld(false); };
  const show = (e: Record<string, string>) => { setErr(e); setTimeout(() => jump(Object.keys(e)[0]), 0); };
  async function save(e: FormEvent) {
    e.preventDefault(); setFail(""); const bad = wrong(d); if (Object.keys(bad).length) return show(bad);
    setBusy(true);
    try { const r = await api<Listing>(item ? `/listings/${id}` : "/listings", item ? "PUT" : "POST", d); keep.del(id); await reload(); go(`/listings/${r.id}`, true); const n = lacks(r.data).length; toast(n ? `저장했어요. ${n}개를 더 채우면 돼요.` : "저장했어요. 필요한 항목을 다 채웠어요."); }
    catch (x) { const a = x as ApiError; if (a.errors) show(a.errors); else setFail(a.status === 401 ? "로그인이 풀렸어요. 적은 내용은 이 창에 남아 있으니 새로고침한 뒤 다시 로그인해 주세요." : a.message); setBusy(false); }
  }
  const no = new Set(lack.map((x) => x.k));
  const F = (k: string, label: string, kid: ReactNode, o: { hint?: string; grp?: boolean } = {}) => <div className="f" key={k} {...(o.grp ? { id: `l-${k}`, role: "group", "aria-labelledby": `t-${k}` } : {})}>
    {o.grp ? <span className="lb" id={`t-${k}`}>{label}{no.has(k) && <i>필요</i>}</span> : <label htmlFor={`l-${k}`}>{label}{no.has(k) && <i>필요</i>}</label>}{kid}{o.hint && <p className="m">{o.hint}</p>}{err[k] && <p className="er" id={`e-${k}`}>{err[k]}</p>}</div>;
  const inp = (k: string, o: { ph?: string; max?: number; unit?: string; n?: "int" | "dec"; type?: string; aria?: string; maxDate?: string } = {}) => { const el = <input id={`l-${k}`} type={o.type ?? "text"} max={o.maxDate} inputMode={o.n === "int" ? "numeric" : o.n ? "decimal" : undefined} maxLength={o.max ?? 40} placeholder={o.ph} aria-label={o.aria} aria-invalid={!!err[k]} value={v[k] ?? ""} onChange={(e) => put({ [k]: o.n ? num(e.target.value, o.n === "dec", o.max ?? 10) : e.target.value })} />; return o.unit ? <div className="un">{el}<span>{o.unit}</span></div> : el; };
  const chips = (k: string, list: readonly (readonly [string, string])[]) => <div className="chips">{list.map(([x, t]) => <button type="button" key={x} className="chip" aria-pressed={v[k] === x} onClick={() => put({ [k]: v[k] === x && k !== "kind" && k !== "deal" ? "" : x })}>{t}</button>)}</div>;
  const box = (k: string, t: string) => <label className="ck"><input type="checkbox" checked={!!v[k]} onChange={(e) => put({ [k]: e.target.checked ? "1" : "" })} />{t}</label>;
  const sel = (k: string, list: readonly string[], ph: string) => <select id={`l-${k}`} value={v[k] ?? ""} onChange={(e) => put({ [k]: e.target.value })}><option value="">{ph}</option>{list.map((x) => <option key={x}>{x}</option>)}</select>;
  const inc = (v.inc ?? "").split(",").filter(Boolean), flip = (i: string) => put({ inc: (inc.includes(i) ? inc.filter((x) => x !== i) : [...inc, i]).join(",") }), amt = needItems(d), sum = inc.reduce((n, i) => n + Number(v[`a${i}`] || 0), 0);
  return <><Top title={item ? "매물 고치기" : "매물 등록"} sub="모르는 항목은 비워 두고 저장해도 돼요" back={back} />
    {old && <div className="note kept"><span>저장하지 않고 나갔던 내용을 불러왔어요.</span><button type="button" onClick={reset}>지우고 다시</button></div>}
    <form className="col lf" onSubmit={save} noValidate>
      <section className="card col"><h2>어떤 매물인가요</h2>
        {F("kind", "매물 종류", chips("kind", KINDS.map((k) => [k.id, k.label])), { grp: true })}
        {F("deal", "거래 형태", chips("deal", DEALS), { grp: true })}
        {F("office", "중개사무소", <select id="l-office" value={v.office ?? ""} onChange={(e) => put({ office: e.target.value })}><option value="">골라 주세요</option>{offices.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select>)}</section>
      {g && v.deal && <>
        <section className="card col"><h2>어디에 있나요</h2>
          {F("jibun", "지번 주소", <><div className="zip"><input id="l-jibun" maxLength={80} placeholder="주소 검색을 눌러 찾으세요" value={v.jibun ?? ""} onChange={(e) => put({ jibun: e.target.value, zip: "", road: "", bcode: "" })} /><button type="button" className="btn t" onClick={() => setFind(true)}>주소 검색</button></div>{v.road && <p className="m">도로명: {v.road}</p>}</>, { hint: g === "shop" || g === "land" ? `광고에는 "${area(d.jibun) || "○○동"}"까지만 나와요.` : undefined })}
          {g === "house" && box("hideLot", "의뢰인이 지번 공개를 원하지 않아요 (동까지만 표시)")}
          {F("name", g === "land" ? "부를 이름 (선택)" : "건물·단지 이름 (선택)", inp("name", { ph: g === "land" ? "예: 도로변 대지" : "예: 망원하늘아파트" }), { hint: "목록에서 알아보기 쉽게 쓰는 이름이에요." })}
          {g !== "land" && <div className="two">{g === "home" && F("dong", "동 (있으면)", inp("dong", { ph: "예: 101", max: 10 }))}{F("ho", "호수 (광고에 안 나옴)", inp("ho", { ph: "예: 1203", max: 10 }))}</div>}
          {((g === "home" && !whole(d)) || g === "shop") && F("floor", "해당 층", inp("floor", { ph: "예: 12, 지하는 B1", max: 6 }))}
          {g === "home" && !whole(d) && box("hideFloor", "의뢰인이 층 공개를 원하지 않아요")}{g === "home" && !whole(d) && v.hideFloor && F("band", "대신 표시할 층", chips("band", [["저", "저층"], ["중", "중층"], ["고", "고층"]]), { grp: true })}
          {g !== "land" && <LedgerBox v={v} put={put} floor={g !== "house" && !whole(d)} />}</section>
        <section className="card col"><h2>가격과 면적</h2>
          {F("price", month ? "보증금" : v.deal === "jeonse" ? "전세 보증금" : "매매가격", inp("price", { n: "int", max: 8, unit: "만 원", ph: "예: 35000" }), { hint: won(d.price) })}
          {month && F("rent", "월세", inp("rent", { n: "int", max: 6, unit: "만 원", ph: "예: 80" }), { hint: won(d.rent) })}
          {F("area", g === "land" ? "면적 (토지대장)" : "전용면적 (건축물대장)", inp("area", { n: "dec", max: 10, unit: "㎡", ph: "예: 59.94" }), { hint: d.area ? `약 ${(Number(d.area) / 3.305785).toFixed(1)}평 (참고용, 광고에는 ㎡로 나와요)` : undefined })}
          {g === "land" && F("jimok", "지목", sel("jimok", JIMOK, "골라 주세요"))}</section>
        {g !== "land" && <><section className="card col"><h2>건물 정보</h2>
          {F("ledger", "건축물대장 상태", chips("ledger", [["ok", "문제 없음"], ["bad", "위반건축물"], ["no", "미등기건물"]]), { grp: true, hint: "위반건축물과 미등기건물은 광고에 꼭 표시해야 해요." })}
          <div className="two">{F("total", "총 층수", inp("total", { n: "int", max: 3, unit: "층", ph: "예: 15" }))}{F("approved", "사용승인일", inp("approved", { type: "date", maxDate: today() }))}</div>
          <div className="two">{F("rooms", g === "shop" ? "방 (선택)" : "방", inp("rooms", { n: "int", max: 2, unit: "개" }))}{F("baths", "욕실", inp("baths", { n: "int", max: 2, unit: "개", ph: "없으면 0" }))}</div>
          {F("dir", "방향", <><div className="two">{<select aria-label="방향" value={v.dir ?? ""} onChange={(e) => put({ dir: e.target.value })}><option value="">방향</option>{DIRS.map((x) => <option key={x} value={x}>{x}향</option>)}</select>}<select aria-label="방향을 잰 기준" value={v.dirBase ?? ""} onChange={(e) => put({ dirBase: e.target.value })}><option value="">기준</option>{(g === "shop" ? ["주된 출입구"] : ["거실", "안방"]).map((x) => <option key={x}>{x}</option>)}</select></div></>, { grp: true })}
          {F("park", "주차대수 (건축물대장)", <>{chips("parkBy", [["all", "총 대수"], ["home", "세대당"]])}<div className="un"><input inputMode="decimal" aria-label="주차대수" maxLength={7} placeholder="없으면 0" value={v.park ?? ""} onChange={(e) => put({ park: num(e.target.value, true, 7) })} /><span>대</span></div></>, { grp: true })}
          {F("parkReal", "실제로 쓸 수 있는 대수가 다르면 (선택)", inp("parkReal", { n: "int", max: 5, unit: "대" }))}</section>
        <section className="card col"><h2>입주와 관리비</h2>
          {F("move", "입주가능일", <>{chips("move", [["now", "즉시입주"], ["day", "날짜"], ["part", "월 초·중·하순"]])}{v.move === "day" && <input type="date" aria-label="입주 날짜" value={v.moveDate ?? ""} onChange={(e) => put({ moveDate: e.target.value })} />}{v.move === "part" && <><input type="month" aria-label="입주하는 달" placeholder="예: 2027-03" value={v.month ?? ""} onChange={(e) => put({ month: e.target.value })} />{chips("part", [["초순", "초순"], ["중순", "중순"], ["하순", "하순"]])}</>}</>, { grp: true })}
          {F("fee", g === "shop" ? "관리비 (선택)" : "관리비", chips("fee", [["flat", "매달 같은 금액"], ["avg", "쓴 만큼 (월평균)"], ["none", "없음"]]), { grp: true })}
          {(v.fee === "flat" || v.fee === "avg") && <>{F("feeWon", v.fee === "avg" ? "월평균 금액" : "월 금액", inp("feeWon", { n: "dec", max: 7, unit: "만 원", ph: "예: 12.5" }), { hint: won(d.feeWon) })}
            {F("inc", amt ? "비목별 금액" : "관리비에 들어 있는 것", <div className="fees">{FEES.map(([i, t]) => <div key={i}><label className="ck"><input type="checkbox" checked={inc.includes(i)} onChange={() => flip(i)} />{t}</label>{amt && inc.includes(i) && inp(`a${i}`, { n: "dec", max: 7, unit: "만 원", aria: `${t} 금액` })}</div>)}</div>, { grp: true, hint: amt ? `월 10만 원 이상이면 비목별 금액을 표시해야 해요. 지금 합계 ${won(String(Math.round(sum * 100) / 100)) || "0원"}` : undefined })}
            {d.fee === "flat" && Number(d.feeWon) >= 10 && box("feeUnknown", "의뢰인이 세부내역을 주지 않아 확인할 수 없어요")}</>}</section></>}
        <section className="card col"><h2>특징과 확인</h2>
          {F("point", "자랑할 점 (선택)", <textarea id="l-point" rows={3} maxLength={300} placeholder="예: 2025년에 욕실을 새로 고침, 망원역 걸어서 7분" value={v.point ?? ""} onChange={(e) => put({ point: e.target.value })} />, { hint: "확인된 사실만 적어 주세요. 광고 글을 쓸 때 사용해요." })}
          {F("src", "어떻게 확인했나요", <>{sel("src", SRCS, "골라 주세요")}<div className="zip"><input type="date" aria-label="확인한 날" max={today()} value={v.checked ?? ""} onChange={(e) => put({ checked: e.target.value })} /><button type="button" className="btn t s" onClick={() => put({ checked: today() })}>오늘</button></div></>)}
          {F("memo", "메모 (광고에는 나오지 않아요)", <textarea id="l-memo" rows={2} maxLength={300} value={v.memo ?? ""} onChange={(e) => put({ memo: e.target.value })} />, { hint: "집주인 이름이나 전화번호는 적지 마세요." })}</section>
        {lack.length > 0 && <p className="note">아직 {lack.length}개를 더 확인해 주세요: {lack.map((x) => x.label).join(", ")}</p>}</>}
      {fail && <p className="note bad" role="alert">{fail}</p>}
      <button className="btn" disabled={busy}>{busy ? "저장하는 중" : lack.length ? "여기까지 저장하기" : "저장하기"}</button>
    </form>{find && <AddressSearch onClose={() => setFind(false)} onPick={(a) => { put({ zip: a.zip, bcode: a.bcode, jibun: a.jibun, road: a.road, ...(a.name ? { name: a.name } : {}) }); setFind(false); }} />}</>;
}
