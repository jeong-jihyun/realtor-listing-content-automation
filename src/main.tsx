import { useCallback, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css";
import "./global.css";
import type { Office } from "../shared/office.ts";
import { ApiError, api, type Me } from "./api";
import type { Listing } from "../shared/listing.ts";
import type { Photo as Pic } from "../shared/photo.ts";
import { PhotoReview } from "./photos";
import { Forget, ListingForm, ListingView, Listings } from "./listings";
import { Home } from "./home";
import type { Post } from "../shared/post.ts";
import { Make, MakeList, live, states } from "./make";
import { Approvals, Broker } from "./approve";
import type { Approval } from "../shared/approval.ts";
import type { Draft, Type } from "../shared/draft.ts";
import { OfficeForm, Offices } from "./offices";
import { Storage, StorageCard } from "./storage";
import { A, Icon, Logo, Photo, Toast, Top, go, toast, usePath } from "./ui";

const NAV = [["/", "홈", "home"], ["/listings", "매물", "list"], ["/make", "제작", "make"], ["/approvals", "승인", "ok"], ["/settings", "설정", "set"]] as const;
const WHY: Record<string, string> = { ready: "구글 로그인을 연결하는 중입니다. 연결이 끝나면 여기서 로그인할 수 있어요.", again: "로그인 시간이 지났어요. 다시 눌러 주세요.", cancel: "로그인을 취소했어요.", fail: "구글과 연결하지 못했어요. 잠시 뒤 다시 해 주세요.", secret: "앱에 넣은 구글 보안 비밀번호가 맞지 않아요. Cloudflare에서 값을 다시 넣어 주세요.", who: "운영자로 등록된 구글 계정이 아니에요. 다른 계정으로 로그인해 주세요." };

function Login({ ready }: { ready: boolean }) {
  const e = ready ? new URLSearchParams(location.search).get("e") ?? "" : "ready";
  return <div className="login"><div className="ph"><Photo id="mangwon-a" alt="햇빛이 드는 거실" /></div><div className="bd"><Logo /><div><h1>매물 한 건을<br />블로그 글과 숏폼으로</h1><p style={{ marginTop: 10 }}>매물 정보와 사진을 넣으면 홍보 글을 만들고, 빠진 표시사항을 점검한 뒤 중개사 승인까지 받습니다.</p></div>
    {WHY[e] && <p className={e === "ready" || e === "cancel" ? "note" : "note bad"} role="status">{WHY[e]}</p>}
    {ready ? <a className="btn" href="/api/auth/google"><svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true"><path fill="#4285F4" d="M45 24.500c0-1.600-.1-2.700-.4-4H24v7.500h12c-.2 1.900-1.500 4.700-4.400 6.600l6.800 5.200c4.100-3.800 6.600-9.300 6.600-15.300" /><path fill="#34A853" d="M24 46c5.900 0 10.900-2 14.500-5.300l-6.900-5.300c-1.800 1.300-4.300 2.200-7.600 2.200-5.800 0-10.700-3.800-12.500-9.100l-7.100 5.400C8 41.100 15.400 46 24 46" /><path fill="#FBBC05" d="M11.500 28.500a13.600 13.600 0 0 1 0-8.800l-7.200-5.500a22 22 0 0 0 0 19.800z" /><path fill="#EA4335" d="M24 10.600c4.100 0 6.900 1.800 8.500 3.300l6.200-6C34.900 4.300 29.900 2 24 2 15.400 2 8 6.900 4.400 14.200l7.100 5.500c1.800-5.300 6.700-9.100 12.500-9.100" /></svg>구글로 로그인</a> : <button className="btn" disabled>구글 로그인 준비 중</button>}
    <p className="m">운영자만 로그인할 수 있습니다. 중개사는 로그인 없이 승인 링크로 확인합니다.</p></div></div>;
}
const WANT = "mh_want";
const want = { set: (p: string) => { try { sessionStorage.setItem(WANT, p); } catch { /* 못 쓰면 홈으로 갑니다 */ } }, take: () => { try { const p = sessionStorage.getItem(WANT); sessionStorage.removeItem(WANT); return p; } catch { return null; } } };
function App() {
  const path = usePath(), [me, setMe] = useState<Me | null>(null), [offices, setOffices] = useState<Office[] | null>(null), [items, setItems] = useState<Listing[]>([]), [pics, setPics] = useState<Pic[]>([]), [drafts, setDrafts] = useState<Draft[]>([]), [aps, setAps] = useState<Approval[]>([]), [posts, setPosts] = useState<Post[]>([]), [fail, setFail] = useState("");
  const reload = useCallback(async () => { const [o, l, p, d, a, w] = await Promise.all([api<Office[]>("/offices"), api<Listing[]>("/listings"), api<Pic[]>("/photos"), api<Draft[]>("/drafts"), api<Approval[]>("/approvals"), api<Post[]>("/posts")]); setPosts(w); setDrafts(d); setAps(a); setOffices(o); setItems(l); setPics(p); }, []);
  const start = useCallback(async () => {
    setFail("");
    try { const m = await api<Me>("/me"); if (m.user) await reload(); setMe(m); } catch (e) { setFail((e as ApiError).message); }
  }, [reload]);
  useEffect(() => { start(); }, [start]);
  useEffect(() => { if (!me) return; 
    // 링크로 들어왔다가 로그인하면 홈이 아니라 보려던 화면으로 보냅니다
    if (!me.user && path !== "/login") { if (path !== "/") want.set(path); go("/login", true); }
    if (me.user) { const to = want.take(); if (to && (path === "/login" || path === "/")) go(to, true); else if (path === "/login") go("/", true); } }, [me, path]);
  // 중개사의 답은 앱으로 돌아오거나 승인 화면을 열 때 새로 읽습니다
  useEffect(() => { if (!me?.user) return; const f = () => { if (document.visibilityState === "visible") api<Approval[]>("/approvals").then(setAps).catch(() => {}); }; if (path === "/approvals") f(); document.addEventListener("visibilitychange", f); return () => document.removeEventListener("visibilitychange", f); }, [me, path]);
  if (fail) return <main><Top title="열지 못했어요" /><div className="col" style={{ maxWidth: 420 }}><p>{fail}</p><button className="btn" onClick={start}>다시 열기</button></div></main>;
  if (!me) return <main aria-busy="true" />;
  if (!me.user) return <Login ready={me.ready} />;
  const list = offices ?? [], id = /^\/settings\/offices\/([\w-]+)$/.exec(path)?.[1], one = list.find((o) => o.id === id), lid = /^\/listings\/([\w-]+)(\/edit)?$/.exec(path), item = items.find((x) => x.id === lid?.[1]), pid = /^\/listings\/[\w-]+\/photos\/([\w-]+)$/.exec(path)?.[1], pic = pics.find((x) => x.id === pid), mk = /^\/make\/([\w-]+)\/(blog|short)$/.exec(path), mi = items.find((x) => x.id === mk?.[1]), act = path === "/" ? "/" : `/${path.split("/")[1]}`;
  const all = states(drafts, aps, items, list, pics), st = all.filter((i) => !i.l.done), ups = live(posts, items, all, list, pics), open = items.filter((x) => !x.done), fresh = st.filter((i) => i.a && !i.a.seen && (i.st === "ok" || i.st === "fix")).length;
  async function out() { try { await api("/auth/logout", "POST", {}); Forget(); go("/", true); setOffices(null); setItems([]); setPics([]); setDrafts([]); setAps([]); setPosts([]); setMe({ ...me!, user: null }); } catch (e) { toast((e as Error).message); } }
  return <>
    <header><Logo /><nav aria-label="주요 메뉴">{NAV.map(([to, t, n]) => <A key={to} to={to} aria-current={to === act ? "page" : undefined}><Icon n={n} /><span>{t}</span>{to === "/approvals" && fresh > 0 && <b className="cnt" aria-label={`새 답 ${fresh}건`}>{fresh}</b>}</A>)}</nav></header>
    <main>{path === "/" ? <Home {...{ st, ups, pics }} offices={list.length} items={open} total={items.length} />
      : path === "/listings" ? <Listings list={items} offices={list} pics={pics} />
      : pic ? <PhotoReview key={`${pic.id}${pic.v}`} photo={pic} list={pics.filter((x) => x.listing_id === pic.listing_id)} reload={reload} />
      : lid?.[1] === "new" ? <ListingForm key="new" offices={list} reload={reload} />
      : item && lid?.[2] ? <ListingForm key={item.id} item={item} offices={list} reload={reload} />
      : item ? <ListingView item={item} posts={ups.filter((x) => x.l.id === item.id)} pics={pics.filter((x) => x.listing_id === item.id)} office={list.find((o) => o.id === item.data.office)} reload={reload} />
      : path === "/make" ? <MakeList list={open} pics={pics} st={st} />
      : mk && mi ? <Make key={path} item={mi} reload={reload} posts={ups.filter((x) => x.l.id === mi.id && x.p.type === mk[2])} type={mk[2] as Type} office={list.find((o) => o.id === mi.data.office)} pics={pics.filter((x) => x.listing_id === mi.id)} draft={drafts.find((x) => x.listing_id === mi.id && x.type === mk[2])} put={(d) => setDrafts((l) => [...l.filter((x) => x.id !== d.id), d])} ap={aps.find((x) => x.listing_id === mi.id && x.type === mk[2])} setAp={(a) => setAps((l) => [...l.filter((x) => x.listing_id !== a.listing_id || x.type !== a.type), a])} />
      : path === "/approvals" ? <Approvals st={st} pics={pics} />
      : id === "new" ? <OfficeForm key="new" list={list} reload={reload} />
      : one ? <OfficeForm key={one.id} office={one} reload={reload} />
      : path === "/settings/storage" ? <Storage {...{ items, pics, ups, reload }} />
      : path === "/settings" ? <><Top title="설정" /><Offices list={list} reload={reload} /><StorageCard pics={pics} end={items.length - open.length} /><section className="sec card col" style={{ maxWidth: 640 }}><div><h3>로그인한 계정</h3><p>{me.user.name}</p><p className="m">{me.user.email}</p></div><button className="btn s" onClick={out}>로그아웃</button></section></>
      : <><Top title="없는 화면이에요" /><A to="/" className="btn t">홈으로 가기</A></>}</main><Toast /></>;
}
const guest = /^\/ok\/([\w-]+)$/.exec(location.pathname)?.[1];
createRoot(document.getElementById("root")!).render(guest ? <Broker token={guest} /> : <App />);
