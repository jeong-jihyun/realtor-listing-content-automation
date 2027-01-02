import { LABEL } from "../shared/approval.ts";
import { dealOf, kindOf, titleOf, type Listing } from "../shared/listing.ts";
import { POST, placeOf } from "../shared/post.ts";
import { src, type Photo as Pic } from "../shared/photo.ts";
import { todo, type Live, type states } from "./make";
import { A, Photo } from "./ui";

const KIND = { blog: "블로그 글", short: "숏폼 대본" };
type Job = { id: string; l: Listing; to: string; tag: string; text: string; hot?: boolean };
/** 오늘 할 일. 급한 것부터 늘어놓습니다 */
export function jobs({ items, st, ups, pics }: { items: Listing[]; st: ReturnType<typeof states>; ups: Live; pics: Pic[] }): Job[] {
  const up = (s: string, text: (p: string) => string, to: (i: Live[0]) => string): Job[] => ups.filter((i) => i.st === s && (s !== "edit" || i.ok)).map((i) => ({ id: i.p.id, l: i.l, to: to(i), tag: POST[i.st], text: text(placeOf(i.p.url)), hot: true }));
  const ask = (s: string[], text: (i: (typeof st)[0]) => string, hot?: boolean): Job[] => st.filter((i) => s.includes(i.st)).map((i) => ({ id: i.x.id, l: i.l, to: `/make/${i.l.id}/${i.x.type}`, tag: LABEL[i.st], text: text(i), hot }));
  const on = (i: (typeof st)[0]) => ups.some((u) => u.l.id === i.l.id && u.p.type === i.x.type && u.st === "edit");
  return [
    ...up("take", (p) => `거래가 끝났어요. ${p} 글을 내려 주세요`, (i) => `/listings/${i.l.id}`), ...up("edit", (p) => `${p}에 올린 글도 고쳐 주세요`, (i) => `/make/${i.l.id}/${i.p.type}`),
    ...ask(["fix"], (i) => `${i.a!.by} 님이 ${KIND[i.x.type]} 수정을 부탁했어요`, true), // 올려 둔 글이 있으면 블로그에 옛 내용이 남아 있는 것이라 먼저 보입니다
    ...ask(["stale", "late", "lock"], (i) => `${on(i) ? "올린 글을 고치려면 " : ""}${KIND[i.x.type]}을 다시 승인받아 주세요`).map((j) => ({ ...j, hot: j.text.startsWith("올린") })).sort((a, b) => Number(b.hot) - Number(a.hot)),
    ...ask(["ok"], (i) => `승인된 ${KIND[i.x.type]}을 올리고 주소를 적어 주세요`).filter((j) => !ups.some((i) => i.l.id === j.l.id && j.to.endsWith(i.p.type))),
    ...items.flatMap((l): Job[] => { const t = todo(l, pics.filter((p) => p.listing_id === l.id)); return t ? [{ id: l.id, l, to: t[0], tag: "준비 중", text: t[1] }] : st.some((i) => i.l.id === l.id) || ups.some((i) => i.l.id === l.id) ? [] : [{ id: l.id, l, to: `/make/${l.id}/blog`, tag: "글 만들기", text: "블로그 글을 바로 만들 수 있어요" }]; }),
    ...ask(["none"], (i) => `${KIND[i.x.type]}을 읽어 보고 승인을 요청해 주세요`),
  ];
}
export function Home(p: { items: Listing[]; st: ReturnType<typeof states>; ups: Live; pics: Pic[]; offices: number; total: number }) {
  const list = jobs(p), wait = p.st.filter((i) => i.st === "wait").length;
  if (p.offices && p.total) return <><div className="hero"><Photo id="mangwon-a" /><div><div><h1>{list.length ? <>오늘 할 일<br />{list.length}가지</> : <>할 일을<br />모두 마쳤어요</>}</h1><p>거래 중인 매물이 {p.items.length}건 있어요.{wait ? ` 중개사 답을 기다리는 글은 ${wait}개예요.` : ""}</p></div><A to="/listings/new" className="btn">매물 등록하기</A></div></div>
    {list.length > 0 && <section className="sec"><div className="hd"><h2>오늘 할 일</h2></div><ul className="jobs">{list.map((j) => { const ph = p.pics.find((x) => x.listing_id === j.l.id); return <li key={`${j.tag}${j.id}`}><A to={j.to}><span className="pc">{ph && <img src={src(ph)} alt="" loading="lazy" />}</span><span className="jt"><span className={j.hot ? "bdg no" : "bdg"}>{j.tag}</span><b>{j.text}</b><span className="m">{titleOf(j.l.data)} · {kindOf(j.l.data)?.label} {dealOf(j.l.data)}</span></span></A></li>; })}</ul></section>}</>;
  return <><div className="hero"><Photo id="mangwon-a" /><div><div><h1>{!p.offices ? <>중개사무소부터<br />등록해 주세요</> : <>첫 매물을<br />등록해 주세요</>}</h1><p>{!p.offices ? "광고에 꼭 들어가는 정보라 가장 먼저 필요해요." : "종류에 맞는 항목만 물어보고 빠진 항목을 알려 드려요."}</p></div><A to={p.offices ? "/listings/new" : "/settings/offices/new"} className="btn">{p.offices ? "매물 등록하기" : "사무소 등록하기"}</A></div></div>
  <section className="sec"><div className="hd"><h2>이렇게 만들어져요</h2></div><div className="ways">{[["nowon-a", "매물 등록", "종류에 맞는 항목만 입력"], ["sangam-a", "사진 검수", "얼굴과 호수를 가리기"], ["seongsu-a", "글과 숏폼", "확인된 정보로만 작성"], ["eunpyeong-a", "중개사 승인", "링크로 확인하고 승인"]].map(([p, t, s]) => <div key={p}><div className="pc"><Photo id={p} /></div><b>{t}</b><p className="m">{s}</p></div>)}</div><p className="m" style={{ marginTop: 16 }}>사진은 3D로 그린 견본입니다.</p></section></>;
}
