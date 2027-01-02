import { useState } from "react";
import { dealOf, kindOf, titleOf, type Listing } from "../shared/listing.ts";
import { ROOM, src, type Photo as Pic } from "../shared/photo.ts";
import { api } from "./api";
import type { Live } from "./make";
import { A, Top, toast } from "./ui";

const sum = (l: Pic[]) => l.reduce((n, p) => n + p.size, 0);
export const mb = (n: number) => (n >= 1024 ** 3 ? `${(n / 1024 ** 3).toFixed(2)}GB` : n ? `${Math.max(0.1, n / 1024 ** 2).toFixed(1)}MB` : "0MB");
export function StorageCard({ pics, end }: { pics: Pic[]; end: number }) {
  return <section className="sec card col" style={{ maxWidth: 640 }}><div><h3>저장 공간</h3><p>사진 {pics.length}장 · {mb(sum(pics))}</p><p className="m">거래가 끝난 매물 {end}건</p></div><A to="/settings/storage" className="btn s">저장 공간 정리하기</A></section>;
}
/** 저절로 지우는 것은 없습니다. 거래가 끝난 매물만 골라서 지울 수 있습니다 */
export function Storage({ items, pics, ups, reload }: { items: Listing[]; pics: Pic[]; ups: Live; reload: () => Promise<void> }) {
  const [on, setOn] = useState<string[]>([]), [ask, setAsk] = useState<"" | "pics" | "all">(""), [busy, setBusy] = useState(false);
  const of = (id: string) => pics.filter((p) => p.listing_id === id), up = (id: string) => ups.filter((x) => x.l.id === id && x.st === "take").length;
  const end = items.filter((x) => x.done).sort((a, b) => a.done! - b.done!), pick = end.filter((x) => on.includes(x.id)), used = sum(pics), mine = pick.flatMap((x) => of(x.id)), left = pick.filter((x) => up(x.id)), rate = (used / ROOM) * 100;
  const flip = (id: string) => { setAsk(""); setOn(on.includes(id) ? on.filter((x) => x !== id) : [...on, id]); };
  async function run() {
    setBusy(true); let n = 0, why = ""; const all = ask === "all";
    for (const x of pick) { if (!all && !of(x.id).length) continue; try { await api(`/listings/${x.id}${all ? "" : "/photos"}`, "DELETE"); n++; } catch (e) { why ||= (e as Error).message; } }
    try { await reload(); } catch (e) { why ||= (e as Error).message; }
    setOn([]); setAsk(""); setBusy(false); toast(why ? `${n}건을 지웠어요. 나머지는 지우지 못했어요: ${why}` : `${n}건의 ${all ? "매물" : "사진"}을 지웠어요.`);
  }
  return <><Top title="저장 공간 정리" sub="직접 지울 때까지 그대로 보관해요" back="/settings" />
    <div className="col" style={{ maxWidth: 640 }}>
      <section className="card col"><div><h2>사진 {mb(used)} 사용 중</h2><p className="m">{pics.length}장 · 무료 한도 {mb(ROOM).replace(".00", "")}의 {used && rate < 0.1 ? "0.1% 미만" : `${rate.toFixed(1)}%`}</p></div>
        <progress max={ROOM} value={used} aria-label="쓰고 있는 저장 공간" />
        <p className={rate >= 80 ? "note bad" : "m"}>{rate >= 80 ? "곧 사진을 올릴 수 없게 돼요. 안 쓰는 매물을 정리해 주세요." : "같은 Cloudflare 계정의 다른 앱과 한도를 함께 써요."}</p></section>
      <div className="hd" style={{ margin: 0 }}><h2>거래가 끝난 매물 {end.length}건</h2>{end.length > 1 && <button type="button" className="chip" onClick={() => { setAsk(""); setOn(on.length === end.length ? [] : end.map((x) => x.id)); }}>{on.length === end.length ? "모두 풀기" : "모두 고르기"}</button>}</div>
      {!end.length ? <p className="note">아직 없어요. 매물 화면에서 거래 완료로 바꾸면 여기에 모여요.</p> : <ul className="jobs ends">{end.map((x) => { const l = of(x.id), n = up(x.id); return <li key={x.id}><label><input type="checkbox" checked={on.includes(x.id)} disabled={busy} onChange={() => flip(x.id)} /><span className="pc">{l[0] && <img src={src(l[0])} alt="" loading="lazy" />}</span><span className="jt"><b>{titleOf(x.data)}</b><span className="m">{kindOf(x.data)?.label} {dealOf(x.data)} · {new Date(x.done!).toLocaleDateString("ko-KR")} 완료</span><span className="m">{l.length ? `사진 ${l.length}장 · ${mb(sum(l))}` : "사진 없음"}</span>{n > 0 && <span className="bdg no">내려야 할 글 {n}개</span>}</span></label></li>; })}</ul>}
      {pick.length > 0 && <section className="card col dock" aria-live="polite">{ask ? <><p className="note bad">{ask === "pics" ? `${pick.length}건의 사진 ${mine.length}장(${mb(sum(mine))})을 지워요. 매물 정보, 글, 승인 기록은 남아요.` : `매물 ${pick.length}건을 지워요. 사진 ${mine.length}장, 글, 승인 기록도 함께 지워져요.`} 되돌릴 수 없어요.</p><div className="two"><button type="button" className="btn s" disabled={busy} onClick={() => setAsk("")}>그대로 두기</button><button type="button" className="btn bad" disabled={busy} onClick={run}>{busy ? "지우는 중" : "지우기"}</button></div></>
        : <><h3>{pick.length}건 골랐어요</h3><div className="two"><button type="button" className="btn s" disabled={!mine.length} onClick={() => setAsk("pics")}>사진만 지우기</button><button type="button" className="btn s" disabled={left.length > 0} onClick={() => setAsk("all")}>매물 지우기</button></div>{left.length > 0 && <p className="m">내려야 할 글이 있는 매물은 지울 수 없어요. 블로그에서 글을 내리고 매물 화면에서 '내렸어요'를 눌러 주세요.</p>}</>}</section>}
    </div></>;
}
